import { STORY_TEXT_OUTLINE_DEFAULT_COLOR, STORY_TEXT_OUTLINE_MAX_WIDTH } from "@shared/story/textOutline";
import { expandLegacyTransformPreset } from "@shared/story/transformLegacy";
import { hasCharacterBehaviourRows } from "@shared/story/characterBehaviours";
import { useDeveloperMode } from "@/lib/developer/developerMode";
import { placementWordFor, supportedTransitionWords, transitionKindFor } from "./commands/transitions";
import type {
    StoryActionPayload,
    StoryBlock,
    StoryBlockId,
    StoryConditionRef,
    StoryControlPayload,
    StoryDeclarationPayload,
    StoryDocument,
    StoryDisplayableTargetKind,
    StoryEndingPage,
    StoryGroupKind,
    StoryLiteralValue,
    StoryNodeActionPayload,
    StoryRumblePresetId,
    StoryScene,
    StorySceneId,
    StoryTransitionRef,
    StoryTransformProps,
    StoryTransformRef,
    StoryTextSegment,
    StoryVariableRef,
    StoryVariableScope,
    StoryVariableValueType,
} from "@shared/types/story";
import {
    authoredCharacterStageName,
    DEFAULT_VIDEO_LEAVE_FADE_MS,
    convertDeclarationDefault,
    isStoryExpressionEvaluable,
    layerActionTargetRef,
    listScenesInDocumentOrder,
    normalizeStageObjectName,
    resolveDisplayableTargetRef,
    resolveStoryGroupRunMode,
    resolveStoryLayerRef,
    savedVariableDefs,
    sceneLabelNames,
    sceneVariableDefs,
    storyGroupKindOfMode,
    storyGroupRunModeFor,
    storyGroupWaits,
    storyPersistentDefs,
    storyTransitionKindOf,
    STORY_RUMBLE_DEFAULT_PRESET,
    STORY_RUMBLE_PRESET_IDS,
    videoLeaveFadeMs,
    videoPlayHidesOnEnd,
    videoPlayWaits,
} from "@shared/types/story";
import { parseSceneTranslationUnitId, sceneTranslationUnitId } from "@shared/types/localization";
import type { VariableRegistryEntry } from "@shared/types/variables/registry";
import { buildMergedVariableView } from "@shared/variables/mergedPersistentView";
import { formatStorySecondsValue, storySecondsToMs } from "@shared/utils/storyTime";
import type { AudioTrackChannel, ProjectAudioTrack } from "@shared/types/audioTrack";
import { audioTrackDisplayName, resolveAudioTrack } from "@shared/types/audioTrack";
import { isBuiltinAppTagId, RELEASE_APP_TAG } from "@shared/types/appTag";
import {
    onWeatherParamGrid,
    resolveWeatherParams,
    snapWeatherParam,
    WEATHER_PARAMS,
    WEATHER_SEED_IDS,
    weatherParamsOf,
    type WeatherParamKey,
    type WeatherParamSpec,
    type WeatherSeedId,
} from "@shared/weather/model";
import { audioBusStatusLine } from "@/lib/story/audioBusStatus";
import { useProjectAudioTracks } from "@/lib/story/useProjectAudioTracks";
import { useProjectAppTags } from "@/lib/story/useProjectAppTags";
import { useProjectSurfaces } from "@/lib/story/useProjectSurfaces";
import { useProjectInputActions } from "@/lib/story/useProjectInputActions";
import { BGM_OBJECT_NAME } from "./storyCommandValues";
import { useTranslation } from "@/lib/i18n";
import type { Translator, TranslationKey } from "@shared/i18n";
import { formatBlueprintValueTypeLabel } from "@/lib/ui-editor/blueprint-nodes/structTypeLabels";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Copy, ExternalLink, Image as ImageIcon, Mic, Palette, Play, RefreshCw, Square, Trash2, Video } from "lucide-react";
import { AssetSelector } from "@/apps/workspace/modules/assets/components/AssetSelector";
import { useAssetSetPickerSource } from "@/apps/workspace/modules/assets/state/useAssetSetPickerSource";
import { resolveAssetDisplayName } from "@/lib/workspace/assets/assetDisplayName";
import { useWorkspace } from "@/apps/workspace/context";
import { EnhancedInput } from "@/lib/components/inputs/EnhancedInput";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import type { Character } from "@/lib/workspace/services/character/Character";
import { isPuppetAppearanceKind } from "@shared/utils/characterAppearanceKinds";
import { Button, FieldLabel, Select, Slider, useSliderDraft, type SelectOption } from "@/lib/components/elements";
import { ColorPickerTrigger } from "@/apps/workspace/modules/properties/framework/fields/ColorPickerField";
import { colorValueToCss, parseColorValue } from "@/apps/workspace/modules/properties/framework/utils/colorUtils";
import { isImeKeyEvent } from "@/lib/utils/imeComposition";
import type { ColorValue } from "@/apps/workspace/modules/properties/framework/types";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import type { Asset } from "@/lib/workspace/services/assets/types";
import { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import type { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import { characterBehavioursReveal } from "@/apps/workspace/modules/properties/fields/characterBehavioursReveal";
import { PROPERTIES_PANEL_ID } from "@/apps/workspace/modules/properties/propertiesPanelId";
import { Services } from "@/lib/workspace/services/services";
import { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import type { BlueprintOpenOptions } from "@/apps/workspace/modules/blueprint-lite/hooks/useOpenBlueprintTarget";
import { useOpenBlueprintTarget } from "@/apps/workspace/modules/blueprint-lite/hooks/useOpenBlueprintTarget";
import { StoryActionBlueprintPreviewCard } from "./StoryActionBlueprintPreviewCard";
import { StoryPluginActionEditor } from "./StoryPluginActionEditor";
import { ConditionEditor, EMPTY_EXPRESSION_CONDITION } from "./ConditionEditor";
import { useAssetObjectUrl } from "@/lib/workspace/hooks/useAssetObjectUrl";
import { useAssetFieldNotice } from "@/lib/workspace/hooks/useAssetFieldNotice";
import type { StoryRowLookups } from "@/lib/story/storyRowProjection";
import { characterRowAppearances, describeBlockSubject, getBlockBadgeInfo } from "./storySceneBlockUtils";
import { useStoryBlueprintNames } from "./useStoryBlueprintNames";
import { useStoryMotionNames } from "./useStoryMotionNames";
import { useStoryVoiceState } from "./useStoryVoiceState";
import { CharacterAppearancePicker } from "./CharacterAppearancePicker";
import { DisplayableTargetField, matchesTarget } from "./DisplayableTargetField";
import { listSceneDisplayableTargets } from "../../story-motion/storyMotionPreviewTarget";
import { StoryLayerField } from "./StoryLayerField";
import { MotionField } from "../../story-motion";
import { PuppetPreview } from "@/apps/workspace/modules/characters/editors/components/PuppetPreview";
import { BeyondStoryDocumentClamp, StoryDocumentClamp } from "./storyInspectorFreeze";
import { useBlueprintDocumentRevision } from "@/apps/workspace/modules/blueprint-lite/hooks/useBlueprintDocumentRevision";
import { isFactoryStoryBlueprintName } from "@shared/types/ui-editor/ownerLabels";
import {
    puppetDescribeStatusKey,
    puppetDescriptionRequestFor,
    usePuppetDescription,
} from "@/lib/workspace/hooks/usePuppetDescription";
import { puppetChoiceOptions, puppetNameOption } from "@/lib/workspace/services/puppet/puppetDescriptionModel";
import { CameraActionEditor } from "./CameraActionEditor";
import { AssetField } from "./AssetField";
import { TransformChannelEditor } from "./TransformChannelEditor";
import { inheritedCharacterEntranceProps } from "@shared/story/characterEntrance";
import { useTransformPresets } from "./useTransformPresets";
import { transformPresetSignature, type ProjectTransformPreset } from "@shared/types/transformPreset";
import {
    Disclosure,
    EasingField,
    FIELD_LABEL_CLASS,
    FieldGrid,
    NumberField,
    SecondsField,
    SegToggle,
    SelectField,
    Section,
    TextField,
    ToggleField,
    type TFunc,
} from "./inspectorFieldKit";
import { WeatherSeedPreview } from "./WeatherSeedPreview";
import { rewriteSegmentText } from "./storyFindReplace";

const TEXTAREA_CLASS = "w-full resize-none rounded-md border border-edge bg-surface-raised px-3 py-2 text-sm text-fg outline-none transition-colors focus:border-primary/50 disabled:cursor-not-allowed disabled:opacity-50";

const variableScopeOptions = (t: TFunc): SelectOption[] => [
    { value: "scene", label: t("storyInspector.variableScope.scene") },
    { value: "saved", label: t("storyInspector.variableScope.saved") },
    { value: "persistent", label: t("storyInspector.variableScope.persistent") },
];

type DeclaredVariableOption = { id: string; name: string; valueType: StoryVariableValueType };

type StoryVariableOptions = {
    scene: DeclaredVariableOption[];
    saved: DeclaredVariableOption[];
    persistent: DeclaredVariableOption[];
};

/**
 * Every variable the picker may offer, per scope.
 *
 * `scene` comes off the story document, which owns that scope outright. The two project scopes are
 * each a union of the project registry and the document's own declaration rows - the same merge the
 * command line and the compiler read - because either surface alone offers the author a strictly
 * smaller list than a typed `/set` accepts. Persistent entries are addressed by `storageKey` and
 * saved ones by `id`, matching the two arms of `StoryVariableRef`.
 */
function useStoryVariableOptions(document: StoryDocument, sceneId: StorySceneId): StoryVariableOptions {
    const { context, isInitialized } = useWorkspace();
    const [registry, setRegistry] = useState<{ saved: VariableRegistryEntry[]; persistent: VariableRegistryEntry[] }>(
        { saved: [], persistent: [] },
    );
    useEffect(() => {
        if (!context || !isInitialized) return;
        const service = context.services.get<LocalBlueprintService>(Services.LocalBlueprint);
        const read = () => {
            setRegistry({
                saved: service.listSavedVariables(),
                persistent: service.listPersistentVariables(),
            });
        };
        read();
        return service.onBlueprintHistoryChanged(read);
    }, [context, isInitialized]);
    return useMemo(() => {
        const sceneDoc = document.scenes[sceneId];
        const scene = Object.values(sceneDoc ? sceneVariableDefs(sceneDoc) : {}).map(variable => ({
            id: variable.id,
            name: variable.name,
            valueType: variable.valueType,
        }));
        const saved = buildMergedVariableView(
            registry.saved,
            Object.values(savedVariableDefs(document)),
        ).entries.map(entry => ({ id: entry.id, name: entry.name, valueType: entry.valueType }));
        const persistent = buildMergedVariableView(
            registry.persistent,
            Object.values(storyPersistentDefs(document)),
        ).entries.map(entry => ({ id: entry.storageKey, name: entry.name, valueType: entry.valueType }));
        return { scene, saved, persistent };
    }, [document, sceneId, registry]);
}

/**
 * {@link StoryRowLookups.projectVariableName} over the very options the pickers list, so the heading
 * that names what the author is editing and the dropdown they edit it with cannot disagree.
 *
 * Each scope is already keyed the way its ref addresses an entry - `saved` by entry id, `persistent`
 * by storage key - which is what lets one indexed read serve both.
 */
function projectVariableNameOf(options: StoryVariableOptions): NonNullable<StoryRowLookups["projectVariableName"]> {
    return (scope, variableId) => options[scope].find(option => option.id === variableId)?.name ?? null;
}

function refVariableId(ref: StoryVariableRef): string {
    return ref.variableId;
}

function makeVariableRef(scope: StoryVariableScope, id: string): StoryVariableRef {
    return { scope, variableId: id };
}

function resolveRefValueType(ref: StoryVariableRef, options: StoryVariableOptions): StoryVariableValueType {
    const id = refVariableId(ref);
    return options[ref.scope].find(option => option.id === id)?.valueType ?? "string";
}

/** Scope + declared-variable picker. Shows variable names; internal ids are never displayed. */
function VariableRefPicker(props: {
    value: StoryVariableRef;
    options: StoryVariableOptions;
    onChange: (ref: StoryVariableRef) => void;
}) {
    const { t } = useTranslation();
    const scope = props.value.scope;
    const declared = props.options[scope];
    const variableOptions: SelectOption[] = declared.length
        ? declared.map(option => ({ value: option.id, label: option.name }))
        : [{ value: "", label: t("storyInspector.noVariablesDeclared") }];
    return (
        <>
            <SelectField
                label={t("storyInspector.field.scope")}
                options={variableScopeOptions(t)}
                value={scope}
                onChange={next => props.onChange(makeVariableRef(next as StoryVariableScope, ""))}
            />
            <SelectField
                label={t("storyInspector.field.variable")}
                options={variableOptions}
                value={refVariableId(props.value)}
                onChange={id => props.onChange(makeVariableRef(scope, String(id)))}
            />
        </>
    );
}

/** Value editor whose control matches the declared variable type. */
function VariableValueField(props: {
    label?: string;
    valueType: StoryVariableValueType;
    value: StoryLiteralValue;
    onChange: (value: StoryLiteralValue) => void;
}) {
    const { t } = useTranslation();
    const label = props.label ?? t("storyInspector.field.value");
    if (props.valueType === "boolean") {
        return <ToggleField label={label} checked={props.value === true} onChange={checked => props.onChange(checked)} />;
    }
    if (props.valueType === "number") {
        return (
            <NumberField
                label={label}
                value={typeof props.value === "number" ? props.value : undefined}
                onChange={value => props.onChange(value ?? 0)}
            />
        );
    }
    if (props.valueType === "json") {
        const text = typeof props.value === "string" ? props.value : JSON.stringify(props.value ?? null);
        return (
            <LabeledTextarea
                label={props.label ?? t("storyInspector.field.valueJson")}
                value={text}
                onChange={next => {
                    try {
                        props.onChange(JSON.parse(next) as StoryLiteralValue);
                    } catch {
                        props.onChange(next);
                    }
                }}
            />
        );
    }
    return <TextField label={label} value={String(props.value ?? "")} onChange={value => props.onChange(value)} />;
}

/**
 * The looks this dropdown no longer OFFERS, and the words a row that is one reads by.
 *
 * Three of them are the clip-path reveals: generators rather than settled poses, which is why every
 * path needing a transform's props up front still cannot fold one (`presetNotFoldable`) and why the
 * working way to ask for one is the `/fx` word of the same name, which the effect editor above offers.
 * They live on the ref as {@link StoryClipReveal} now rather than as presets, but they read back here
 * under the names an author knows them by.
 *
 * `custom` is the fourth, and it is new: since v18 a row may state two channels at once (scale AND
 * rotate), which the single-preset model could not express and no name on this list covers. Showing
 * the word is how the field admits that rather than rendering an empty trigger over a row that does
 * something real.
 */
const RETIRED_TRANSFORM_PRESETS: Readonly<Record<string, string>> = {
    circleReveal: "storyInspector.transformPreset.circleReveal",
    circleClose: "storyInspector.transformPreset.circleClose",
    wipe: "storyInspector.transformPreset.slideReveal",
    custom: "storyInspector.transformPreset.custom",
};

/**
 * The looks a transform can be SET to, in the dropdown that sets one.
 *
 * `current` is a parameter because of the four above: a row that already is one gets it back on the
 * list, so the field shows what the block actually says instead of the empty trigger an unlisted value
 * renders as. Dropping a value from a picker must not make the documents it came from unreadable -
 * only unwritable.
 */
/**
 * How a preset the project saved is spelled in the dropdown's value space.
 *
 * Prefixed rather than bare so a preset can be called `zoom` without becoming the shipped `zoom`:
 * the two lists are written by different people and neither can be asked to avoid the other's words.
 */
const PROJECT_PRESET_PREFIX = "project:";

const transformPresetOptions = (
    t: TFunc,
    current?: string,
    projectPresets: readonly ProjectTransformPreset[] = [],
): SelectOption[] => [
    { value: "none", label: t("common.none") },
    { value: "left", label: t("storyInspector.transformPreset.left") },
    { value: "center", label: t("storyInspector.transformPreset.center") },
    { value: "right", label: t("storyInspector.transformPreset.right") },
    { value: "fadeIn", label: t("storyInspector.transformPreset.fadeIn") },
    { value: "fadeOut", label: t("storyInspector.transformPreset.fadeOut") },
    { value: "slideLeft", label: t("storyInspector.transformPreset.slideLeft") },
    { value: "slideRight", label: t("storyInspector.transformPreset.slideRight") },
    { value: "slideUp", label: t("storyInspector.transformPreset.slideUp") },
    { value: "slideDown", label: t("storyInspector.transformPreset.slideDown") },
    { value: "zoom", label: t("storyInspector.transformPreset.zoom") },
    { value: "scale", label: t("storyInspector.transformPreset.scale") },
    { value: "rotate", label: t("storyInspector.transformPreset.rotate") },
    { value: "opacity", label: t("storyInspector.transformPreset.opacity") },
    { value: "darken", label: t("storyInspector.transformPreset.darken") },
    { value: "flip", label: t("storyInspector.transformPreset.flip") },
    ...(current && current in RETIRED_TRANSFORM_PRESETS
        ? [{ value: current, label: t(RETIRED_TRANSFORM_PRESETS[current] as TranslationKey) }]
        : []),
    // The project's own, after the shipped names and marked as the project's: the two are picked
    // the same way and mean the same thing to a row, and only their authorship differs.
    ...projectPresets.map(preset => ({
        value: `${PROJECT_PRESET_PREFIX}${preset.id}`,
        label: preset.name,
        secondaryLabel: t("storyInspector.transformCard.projectLabel"),
    })),
];

/**
 * Where a transition editor sits, which decides both which kinds it offers and how they are named.
 *
 * `scene` is a whole-screen change (`/bg`, `/jump`); `expression` is one object's frame changing in
 * place - a portrait swap, or an image row setting a new source. They differ by more than taste: a
 * rule image is painted for the whole frame, so playing one through a sprite-sized window shows a
 * corner of a picture, which is why the `t=` vocabulary refuses it on a swap.
 */
type TransitionEditorContext = "scene" | "expression";

/** The kinds, in menu order, with the word the editor calls each one. */
const TRANSITION_KIND_ORDER: readonly StoryTransitionRef["kind"][] = [
    "dissolve", "fadeIn", "blurDissolve", "maskCircle", "softIris", "softWipe", "blinds",
    "barnDoor", "clock", "fan", "dots", "slide", "throughColor", "darkness", "exposure", "ruleReveal",
];

/**
 * The kinds this context offers.
 *
 * Filtered through the `t=` vocabulary rather than listed by hand, so the menu and the command line
 * cannot drift apart. Both halves of that drift were real: the menu offered `ruleReveal` on a
 * portrait swap, which the vocabulary refuses outright, and it offered `maskWipe`, which no word
 * names at all - so a row set to it printed `t=maskWipe`, and `maskwipe` is an alias of `wipe`, so
 * reading the line back turned the hard edge into a feathered one.
 */
const transitionOptions = (t: TFunc, context: TransitionEditorContext): SelectOption[] => {
    const offered = new Set(
        supportedTransitionWords(context)
            .map(word => transitionKindFor(context, word))
            .filter((kind): kind is StoryTransitionRef["kind"] => Boolean(kind)),
    );
    return [
        { value: "none", label: t("common.none") },
        ...TRANSITION_KIND_ORDER
            .filter(kind => offered.has(kind))
            .map(kind => ({ value: kind, label: t(`storyInspector.transition.${kind}` as TranslationKey) })),
    ];
};

const wipeDirectionOptions = (t: TFunc): SelectOption[] => [
    { value: "left", label: t("storyInspector.wipeDirection.left") },
    { value: "right", label: t("storyInspector.wipeDirection.right") },
    { value: "top", label: t("storyInspector.wipeDirection.top") },
    { value: "bottom", label: t("storyInspector.wipeDirection.bottom") },
];

const blindsOrientationOptions = (t: TFunc): SelectOption[] => [
    { value: "horizontal", label: t("storyInspector.blindsOrientation.horizontal") },
    { value: "vertical", label: t("storyInspector.blindsOrientation.vertical") },
];

const clockDirectionOptions = (t: TFunc): SelectOption[] => [
    { value: "clockwise", label: t("storyInspector.clockDirection.clockwise") },
    { value: "counterclockwise", label: t("storyInspector.clockDirection.counterclockwise") },
];

const irisShapeOptions = (t: TFunc): SelectOption[] => [
    { value: "circle", label: t("storyInspector.irisShape.circle") },
    { value: "ellipse", label: t("storyInspector.irisShape.ellipse") },
];

const throughColorPatternOptions = (t: TFunc): SelectOption[] => [
    { value: "plain", label: t("storyInspector.throughColorPattern.plain") },
    { value: "linear", label: t("storyInspector.throughColorPattern.linear") },
    { value: "blinds", label: t("storyInspector.throughColorPattern.blinds") },
    { value: "iris", label: t("storyInspector.throughColorPattern.iris") },
    { value: "barnDoor", label: t("storyInspector.transition.barnDoor") },
    { value: "clock", label: t("storyInspector.transition.clock") },
    { value: "fan", label: t("storyInspector.transition.fan") },
    { value: "dots", label: t("storyInspector.transition.dots") },
];

/** How the colour comes back off the frame once the hold is over. */
const throughColorUncoverOptions = (t: TFunc): SelectOption[] => [
    { value: "retreat", label: t("storyInspector.throughColorUncover.retreat") },
    { value: "continue", label: t("storyInspector.throughColorUncover.continue") },
];

const transitionHints = (t: TFunc): Record<string, string> => ({
    dissolve: t("storyInspector.transitionHint.dissolve"),
    blurDissolve: t("storyInspector.transitionHint.blurDissolve"),
    fadeIn: t("storyInspector.transitionHint.fadeIn"),
    maskCircle: t("storyInspector.transitionHint.maskCircle"),
    softIris: t("storyInspector.transitionHint.softIris"),
    softWipe: t("storyInspector.transitionHint.softWipe"),
    blinds: t("storyInspector.transitionHint.blinds"),
    barnDoor: t("storyInspector.transitionHint.barnDoor"),
    clock: t("storyInspector.transitionHint.clock"),
    fan: t("storyInspector.transitionHint.fan"),
    dots: t("storyInspector.transitionHint.dots"),
    slide: t("storyInspector.transitionHint.slide"),
    throughColor: t("storyInspector.transitionHint.throughColor"),
    darkness: t("storyInspector.transitionHint.darkness"),
    exposure: t("storyInspector.transitionHint.exposure"),
    ruleReveal: t("storyInspector.transitionHint.ruleReveal"),
});

const imageOperationOptions = (t: TFunc): SelectOption[] => [
    { value: "create", label: t("storyInspector.imageOperation.create") },
    { value: "setSource", label: t("storyInspector.imageOperation.setSource") },
    { value: "show", label: t("common.show") },
    { value: "hide", label: t("common.hide") },
];

/**
 * The three things a displayable row can BE - and only those.
 *
 * Twelve more words used to sit here: mask, clip, filter, blend, the two circles, the wipe and their
 * restores. None of them was ever an operation. Since v18 they are channels of the transform's prop
 * bag, several of which one row states at once, so a dropdown that made the author pick exactly one
 * could not describe `/transform hero pos=left blur=4` at all - and picking one hid every other
 * channel the row held. They are the transform's channel list now (`TransformChannelEditor`), which
 * is a list precisely because the bag is one.
 */
const displayableOperationOptions = (t: TFunc): SelectOption[] => [
    { value: "transform", label: t("storyInspector.displayableOperation.transform") },
    { value: "show", label: t("common.show") },
    { value: "hide", label: t("common.hide") },
    // Listed so a `/front` row reads its own verb back here rather than showing an empty select. It
    // is the one entry with nothing to configure - see the transform editor's guard below.
    { value: "bringToFront", label: t("storyInspector.displayableOperation.bringToFront") },
    // The pair that repeats. `loop` configures exactly like `transform` - it is the same bag, played
    // over and over - while `stopLoop` states no bag at all, so it shares `bringToFront`'s guard.
    { value: "loop", label: t("storyInspector.displayableOperation.loop") },
    { value: "stopLoop", label: t("storyInspector.displayableOperation.stopLoop") },
];

const displayableEffectHints = (t: TFunc): Record<string, string> => ({
    mask: t("storyInspector.displayableEffectHint.mask"),
    clearMask: t("storyInspector.displayableEffectHint.clearMask"),
    clip: t("storyInspector.displayableEffectHint.clip"),
    clearClip: t("storyInspector.displayableEffectHint.clearClip"),
    filter: t("storyInspector.displayableEffectHint.filter"),
    clearFilter: t("storyInspector.displayableEffectHint.clearFilter"),
    backdrop: t("storyInspector.displayableEffectHint.backdrop"),
    blend: t("storyInspector.displayableEffectHint.blend"),
    darken: t("storyInspector.displayableEffectHint.darken"),
    circleReveal: t("storyInspector.displayableEffectHint.circleReveal"),
    circleClose: t("storyInspector.displayableEffectHint.circleClose"),
    wipe: t("storyInspector.displayableEffectHint.wipe"),
});

const textOperationOptions = (t: TFunc): SelectOption[] => [
    { value: "create", label: t("storyInspector.textOperation.create") },
    { value: "setText", label: t("storyInspector.textOperation.setText") },
    { value: "show", label: t("common.show") },
    { value: "hide", label: t("common.hide") },
    { value: "setFontSize", label: t("storyInspector.textOperation.setFontSize") },
    { value: "setFontColor", label: t("storyInspector.textOperation.setFontColor") },
    { value: "setFont", label: t("storyInspector.textOperation.setFont") },
];

// `transform` is intentionally omitted: transforming a layer goes through the unified
// "Transform displayable" target list (which includes both built-in layers). `transform` remains
// valid in the type + compiler so pre-existing layer-transform blocks still compile; it is just no
// longer offered as a new choice here. So is `setZIndex`, offered only on a row that already holds
// it: the scene's layer stack is where a layer's place is set now. Declaring a layer is not a row's
// to do at all - the scene declares its layers.
const layerOperationOptions = (t: TFunc, current: string): SelectOption[] => [
    { value: "show", label: t("common.show") },
    { value: "hide", label: t("common.hide") },
    ...(current === "setZIndex" ? [{ value: "setZIndex", label: t("storyInspector.layerOperation.setZIndex") }] : []),
];

// `play` first: it is the row that brings a clip on, and the others name a clip a play defined.
const videoOperationOptions = (t: TFunc): SelectOption[] => [
    { value: "play", label: t("storyInspector.videoOperation.play") },
    { value: "pause", label: t("storyInspector.videoOperation.pause") },
    { value: "resume", label: t("storyInspector.videoOperation.resume") },
    { value: "seek", label: t("storyInspector.videoOperation.seek") },
    { value: "stop", label: t("storyInspector.videoOperation.stop") },
    { value: "hide", label: t("common.hide") },
];

/** How a clip leaves: the two words `out=` takes on a clip, under the labels it has on a picture. */
const videoLeaveOptions = (t: TFunc): SelectOption[] => [
    { value: "fade", label: t("storyInspector.transformPreset.fadeOut") },
    { value: "none", label: t("common.none") },
];

const audioOperationOptions = (t: TFunc): SelectOption[] => [
    { value: "setBgm", label: t("storyInspector.audioOperation.setBgm") },
    { value: "playSound", label: t("storyInspector.audioOperation.playSound") },
    { value: "stopSound", label: t("storyInspector.audioOperation.stopSound") },
    { value: "pauseSound", label: t("storyInspector.audioOperation.pauseSound") },
    { value: "resumeSound", label: t("storyInspector.audioOperation.resumeSound") },
    { value: "setVolume", label: t("storyInspector.audioOperation.setVolume") },
    { value: "setRate", label: t("storyInspector.audioOperation.setRate") },
    { value: "muteSound", label: t("storyInspector.audioOperation.muteSound") },
    { value: "seekSound", label: t("storyInspector.audioOperation.seekSound") },
];

const waitModeOptions = (t: TFunc): SelectOption[] => [
    { value: "duration", label: t("storyInspector.waitMode.duration") },
    { value: "click", label: t("storyInspector.waitMode.click") },
];

const branchOptions = (t: TFunc): SelectOption[] => [
    { value: "if", label: t("storyInspector.branch.if") },
    { value: "elseIf", label: t("storyInspector.branch.elseIf") },
    { value: "else", label: t("storyInspector.branch.else") },
];

export function ActionInspector(props: {
    block: StoryBlock;
    document: StoryDocument;
    sceneId: StorySceneId;
    characters: Character[];
    onUpdatePayload: (payload: StoryBlock["payload"]) => void;
    onClose: () => void;
    onSetDialogueCharacter: (characterId: string | undefined) => void;
    generateTextId: () => string;
    /** Add a layer to the scene's stack and return its id. */
    onCreateLayer: () => string | null;
    /** Show the scene's layers - the live preview's layer view. */
    onManageLayers?: () => void;
}) {
    const { context, isInitialized } = useWorkspace();
    const block = props.block;
    const { label, icon: Icon, iconColor } = getBlockBadgeInfo(block);
    const assetsService = useMemo(
        () => (context && isInitialized ? context.services.get<AssetsService>(Services.Assets) : null),
        [context, isInitialized],
    );
    /** Names, not ids: an asset id in the heading tells the author nothing about what they picked. */
    const resolveAssetName = useCallback(
        (assetId: string): string | null => resolveAssetDisplayName(context?.services, assetId),
        [context],
    );
    const resolveMotionName = useStoryMotionNames();
    const blueprintName = useStoryBlueprintNames();
    const variableOptions = useStoryVariableOptions(props.document, props.sceneId);
    const projectSurfaces = useProjectSurfaces();
    const projectInputActions = useProjectInputActions();
    const subject = describeBlockSubject(
        block,
        props.characters,
        resolveAssetName,
        props.document.scenes[props.sceneId],
        props.document.scenes,
        resolveMotionName,
        projectVariableNameOf(variableOptions),
        blueprintName,
        {
            surfaceName: surfaceId => projectSurfaces.find(page => page.id === surfaceId)?.name ?? null,
            inputActionName: actionId => projectInputActions.find(action => action.id === actionId)?.name ?? null,
        },
    );
    /**
     * The read-only clamp for a frozen workspace, and why it is a `<fieldset>` rather than a
     * `freeze.writes()` per control: see `storyInspectorFreeze`, which also holds the inner clamp
     * for the few subtrees here that write past this document.
     *
     * The story id comes from the document rather than from `useStoryDocumentScope`, because this
     * inspector is mounted by the properties panel and not by the scene editor's own tree - it is
     * outside that provider, and the context would answer "I cannot say which document this is".
     */
    const fields = (
        <InspectorFields
            block={block}
            document={props.document}
            sceneId={props.sceneId}
            characters={props.characters}
            onUpdatePayload={props.onUpdatePayload}
            onSetDialogueCharacter={props.onSetDialogueCharacter}
            generateTextId={props.generateTextId}
            onCreateLayer={props.onCreateLayer}
            onManageLayers={props.onManageLayers}
        />
    );

    return (
        // The body of the properties panel: no floating-card chrome, and no close button either — the
        // rail follows the selection now, so there is nothing here to dismiss. Escape still reaches the
        // controller (the row keeps its selection, the editor leaves inspector mode).
        //
        // Not when the Escape was somebody else's: an input method cancelling a conversion in one of
        // the fields, or a control that already answered it. A picker opened from a field is a
        // floating layer and takes its own Escape before this ever sees it.
        <div
            onKeyDown={event => {
                if (event.defaultPrevented || isImeKeyEvent(event)) {
                    return;
                }
                if (event.key === "Escape") {
                    event.stopPropagation();
                    props.onClose();
                }
            }}
        >
            <div className="mb-3 flex items-center gap-2">
                <span
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-edge bg-fill-subtle"
                    style={{ boxShadow: `inset 0 0 0 1px ${iconColor}22` }}
                >
                    <Icon className="h-4 w-4" style={{ color: iconColor }} />
                </span>
                <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-fg">{label}</div>
                    {/* Up to two lines, then cut: the subject is what the row says, and a dialogue
                        line truncated to one line hid most of it with no way to read the rest. */}
                    <div className="line-clamp-2 break-words text-xs text-fg-subtle">{subject}</div>
                </div>
            </div>
            <StoryDocumentClamp storyId={props.document.id}>{fields}</StoryDocumentClamp>
        </div>
    );
}

/**
 * Whether this line sets off the cast's behaviours (`@shared/story/characterBehaviours`). On by
 * default; off makes the line count as though the floor had not changed hands.
 *
 * Shown only in a project where some character has a behaviour row: anywhere else the switch would
 * be a control that changes nothing.
 */
function CharacterBehavioursToggle(props: {
    characters: Character[];
    payload: Extract<StoryNodeActionPayload, { action: "dialogue" | "narration" }>;
    onUpdatePayload: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    if (!props.characters.some(character => hasCharacterBehaviourRows(character.profile.getBehaviours()))) {
        return null;
    }
    return (
        <ToggleField
            label={t("storyInspector.field.characterBehaviours")}
            checked={props.payload.skipCharacterBehaviours !== true}
            onChange={checked => {
                const { skipCharacterBehaviours: _skipped, ...rest } = props.payload;
                props.onUpdatePayload(checked ? rest : { ...rest, skipCharacterBehaviours: true });
            }}
        />
    );
}

/**
 * From a line to its speaker's behaviours. The line is where an author sees what the rest of the cast
 * does while someone speaks; where that is written is the character's own panel.
 */
function SpeakerBehavioursLink(props: { characterId: string }) {
    const { t } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    const open = () => {
        const character = context && isInitialized
            ? context.services.get<CharacterService>(Services.Character).getCharacter(props.characterId)
            : null;
        if (!context || !character) {
            return;
        }
        const uiService = context.services.get<UIService>(Services.UI);
        uiService.getStore().setSelection({ type: "character", data: character });
        uiService.panels.show(PROPERTIES_PANEL_ID);
        characterBehavioursReveal.request({ characterId: props.characterId });
    };
    return (
        <div>
            <Button size="sm" variant="ghost" onClick={open}>{t("storyInspector.editBehaviours")}</Button>
        </div>
    );
}

function InspectorFields(props: {
    block: StoryBlock;
    document: StoryDocument;
    sceneId: StorySceneId;
    characters: Character[];
    onUpdatePayload: (payload: StoryBlock["payload"]) => void;
    onSetDialogueCharacter: (characterId: string | undefined) => void;
    generateTextId: () => string;
    /** Add a layer to the scene's stack and return its id. */
    onCreateLayer: () => string | null;
    /** Show the scene's layers - the live preview's layer view. */
    onManageLayers?: () => void;
}) {
    const { t } = useTranslation();
    const { block } = props;
    if (block.kind === "nodeAction") {
        const payload = block.payload;
        if (payload.action === "narration") {
            return (
                <div className="grid grid-cols-1 gap-2">
                    <div className="text-xs text-fg-subtle">{t("storyInspector.narration.editHint")}</div>
                    <TextIdReadout text={payload.text} />
                    <CharacterBehavioursToggle characters={props.characters} payload={payload} onUpdatePayload={props.onUpdatePayload} />
                    <VoiceInspectorSection block={block} />
                </div>
            );
        }
        if (payload.action === "dialogue") {
            // A line spoken by a bare name is not unassigned: it is listed as that name, so the field
            // says who speaks the line, and picking it again is a no-op rather than dropping the name.
            const bareName = !payload.characterId && payload.speakerName ? payload.speakerName : null;
            const bareNameValue = bareName === null ? null : `name:${bareName}`;
            const characterOptions: SelectOption[] = [
                { value: "", label: t("storyInspector.unassigned") },
                ...(bareNameValue === null ? [] : [{ value: bareNameValue, label: t("story.rowMenu.speakerNameOnly", { name: bareName ?? "" }) }]),
                ...props.characters.map(character => ({
                    value: character.profile.getId(),
                    label: character.profile.getName(),
                })),
            ];
            return (
                <div className="grid grid-cols-1 gap-2">
                    <FieldGrid cols={2}>
                        <SelectField
                            label={t("storyInspector.field.character")}
                            options={characterOptions}
                            value={payload.characterId ?? bareNameValue ?? ""}
                            onChange={value => {
                                if (bareNameValue !== null && value === bareNameValue) {
                                    return;
                                }
                                props.onSetDialogueCharacter(String(value) || undefined);
                            }}
                        />
                        <TextIdReadout text={payload.text} />
                    </FieldGrid>
                    <CharacterBehavioursToggle characters={props.characters} payload={payload} onUpdatePayload={props.onUpdatePayload} />
                    {payload.characterId && <SpeakerBehavioursLink characterId={payload.characterId} />}
                    <VoiceInspectorSection block={block} />
                </div>
            );
        }
        if (payload.action === "choice") {
            return (
                <TextSegmentEditor
                    label={t("storyInspector.choice.prompt")}
                    text={payload.prompt}
                    role="choicePrompt"
                    generateTextId={props.generateTextId}
                    onChange={text => props.onUpdatePayload({ ...payload, prompt: text })}
                />
            );
        }
        if (payload.action === "choiceOption") {
            return (
                <div className="grid grid-cols-1 gap-2">
                    <TextSegmentEditor
                        label={t("storyInspector.choiceOption.optionText")}
                        text={payload.text}
                        role="choiceText"
                        generateTextId={props.generateTextId}
                        onChange={text => props.onUpdatePayload({ ...payload, text })}
                    />
                    <Section title={t("storyInspector.section.conditions")}>
                        <div className="grid grid-cols-1 gap-2">
                            <div>
                                <div className={FIELD_LABEL_CLASS}>{t("storyInspector.choiceOption.hiddenWhen")}</div>
                                <ConditionEditor
                                    document={props.document}
                                    sceneId={props.sceneId}
                                    value={payload.hiddenWhen}
                                    onChange={hiddenWhen => props.onUpdatePayload({ ...payload, hiddenWhen })}
                                />
                            </div>
                            <div>
                                <div className={FIELD_LABEL_CLASS}>{t("storyInspector.choiceOption.disabledWhen")}</div>
                                <ConditionEditor
                                    document={props.document}
                                    sceneId={props.sceneId}
                                    value={payload.disabledWhen}
                                    onChange={disabledWhen => props.onUpdatePayload({ ...payload, disabledWhen })}
                                />
                            </div>
                            <div className="text-2xs text-fg-subtle">{t("storyInspector.choiceOption.hint")}</div>
                        </div>
                    </Section>
                    {/* Present only where the project voices its choices - the section reads the same
                        switch the voice table does, and answers null when the option is not script. */}
                    <VoiceInspectorSection block={block} />
                </div>
            );
        }
    }
    if (block.kind === "action") {
        return (
            <ActionPayloadFields
                block={block}
                document={props.document}
                sceneId={props.sceneId}
                payload={block.payload}
                characters={props.characters}
                onChange={props.onUpdatePayload}
                onCreateLayer={props.onCreateLayer}
                onManageLayers={props.onManageLayers}
            />
        );
    }
    if (block.kind === "control") {
        return <ControlPayloadFields document={props.document} sceneId={props.sceneId} payload={block.payload} onChange={props.onUpdatePayload} />;
    }
    if (block.kind === "jump") {
        const payload = block.payload;
        const sceneOptions = listScenesInDocumentOrder(props.document).map(scene => ({
            value: scene.id,
            label: scene.name,
        }));
        return (
            <div className="grid grid-cols-1 gap-3">
                <div className="max-w-sm">
                    <SelectField
                        label={t("storyInspector.jump.targetScene")}
                        options={sceneOptions}
                        value={payload.targetSceneId}
                        onChange={targetSceneId => props.onUpdatePayload({ ...payload, targetSceneId: String(targetSceneId) })}
                    />
                </div>
                <ToggleField
                    label={t("storyInspector.jump.returnable")}
                    checked={Boolean(payload.returnable)}
                    onChange={checked => props.onUpdatePayload({
                        ...payload,
                        // Cleared rather than set to false: a row that is not returnable carries no
                        // field at all, which is the shape every row written before this had.
                        returnable: checked ? true : undefined,
                    })}
                />
                <TransitionEditor
                    value={payload.transition}
                    context="scene"
                    onChange={transition => props.onUpdatePayload({ ...payload, transition })}
                />
            </div>
        );
    }
    if (block.kind === "note") {
        return (
            <TextSegmentEditor
                label={t("storyInspector.note.label")}
                text={block.payload.text}
                role="note"
                generateTextId={props.generateTextId}
                onChange={text => props.onUpdatePayload({ ...block.payload, text })}
            />
        );
    }
    if (block.kind === "declaration") {
        return <DeclarationPayloadFields payload={block.payload} onChange={props.onUpdatePayload} />;
    }
    // A block kind with no fields of its own contributes no field stack. The inspector's header
    // already names the row; a line reporting that there is nothing to edit is that fact twice.
    return null;
}

const declarationTypeOptions = (t: TFunc): SelectOption[] =>
    (["boolean", "number", "string", "json"] as const).map(type => ({
        value: type,
        label: formatBlueprintValueTypeLabel(type, t, "option"),
    }));

/** Editor for a `declaration` row - the row IS the variable, so this edits the declaration itself. */
function DeclarationPayloadFields(props: {
    payload: StoryDeclarationPayload;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const payload = props.payload;
    return (
        <div className="nl-field-grid">
            <TextField
                label={t("storyInspector.declaration.name")}
                value={payload.name}
                onChange={name => props.onChange({ ...payload, name })}
            />
            <SelectField
                label={t("storyInspector.declaration.type")}
                options={declarationTypeOptions(t)}
                value={payload.valueType}
                onChange={value => {
                    const valueType = String(value) as StoryVariableValueType;
                    // Keeps the default where it still reads in the new type, instead of zeroing it.
                    props.onChange({ ...payload, valueType, defaultValue: convertDeclarationDefault(payload.defaultValue, valueType) });
                }}
            />
            <VariableValueField
                label={t("storyInspector.declaration.default")}
                valueType={payload.valueType}
                value={payload.defaultValue ?? null}
                onChange={defaultValue => props.onChange({ ...payload, defaultValue })}
            />
            <TextField
                label={t("storyInspector.declaration.description")}
                value={payload.description ?? ""}
                onChange={description => props.onChange({ ...payload, description: description || undefined })}
            />
        </div>
    );
}

function SetVariableEditor(props: {
    document: StoryDocument;
    sceneId: StorySceneId;
    payload: Extract<StoryActionPayload, { action: "setVariable" }>;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const options = useStoryVariableOptions(props.document, props.sceneId);
    const valueType = resolveRefValueType(props.payload.target, options);
    const sceneValue = props.payload.expression || typeof props.payload.value !== "string"
        ? null
        : parseSceneTranslationUnitId(props.payload.value);
    return (
        <div className="nl-field-grid">
            <VariableRefPicker
                value={props.payload.target}
                options={options}
                onChange={target => props.onChange({ ...props.payload, target })}
            />
            {sceneValue !== null ? (
                <SceneReferenceValueField
                    document={props.document}
                    sceneId={sceneValue}
                    onChange={value => props.onChange({ ...props.payload, value, expression: undefined })}
                />
            ) : (
                <VariableValueField
                    valueType={valueType}
                    value={props.payload.value}
                    onChange={value => props.onChange({ ...props.payload, value })}
                />
            )}
        </div>
    );
}

/**
 * The value of a `/set` that stores a scene reference (`scene:<id>`), shown and picked as the scene.
 *
 * The runtime reads such a value as that scene's name wherever it is displayed - a save slot's place
 * is what the skeleton stores it for - so the field offers the scenes by name, as the row's own value
 * token does, and writes the reference back. A reference whose scene is gone reads as missing.
 */
function SceneReferenceValueField(props: {
    document: StoryDocument;
    sceneId: StorySceneId;
    onChange: (value: string) => void;
}) {
    const { t } = useTranslation();
    const scenes = listScenesInDocumentOrder(props.document);
    const current = sceneTranslationUnitId(props.sceneId);
    const sceneOptions: SelectOption[] = [
        ...(scenes.some(scene => scene.id === props.sceneId)
            ? []
            : [{ value: current, label: t("storyInspector.setVariable.missingScene") }]),
        ...scenes.map(scene => ({ value: sceneTranslationUnitId(scene.id), label: scene.name })),
    ];
    return (
        <SelectField
            label={t("storyInspector.field.value")}
            options={sceneOptions}
            value={current}
            onChange={value => props.onChange(String(value))}
        />
    );
}

type InputPayload = Extract<StoryActionPayload, { action: "input" }>;

/** The rumble shapes the picker offers, `stop` last - the one that ends a rumble rather than starting one. */
const RUMBLE_PICKER_VALUES = [...STORY_RUMBLE_PRESET_IDS, "stop"] as const;

/**
 * The inspector for `/rumble`, `/input`, `/waitinput`, `/hold` and `/mash`.
 *
 * One editor for the one payload arm, switching on the operation the way the row's own line does.
 * The result variable offers boolean variables only: the row writes `true` or `false`, so a number
 * would be a choice the command line refuses and the compiler cannot honour.
 */
function InputActionEditor(props: {
    document: StoryDocument;
    sceneId: StorySceneId;
    payload: InputPayload;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const { payload, onChange } = props;
    const actions = useProjectInputActions();
    const variables = useStoryVariableOptions(props.document, props.sceneId);

    if (payload.operation === "rumble" || payload.operation === "stopRumble") {
        const shape = payload.operation === "stopRumble" ? "stop" : payload.preset ?? STORY_RUMBLE_DEFAULT_PRESET;
        const shapeOptions: SelectOption[] = RUMBLE_PICKER_VALUES.map(value => ({
            value,
            label: t(`story.enumValue.${value}` as TranslationKey),
        }));
        const setShape = (next: string) => {
            if (next === "stop") {
                onChange({ action: "input", operation: "stopRumble" });
                return;
            }
            const base = payload.operation === "rumble" ? payload : { action: "input" as const, operation: "rumble" as const };
            onChange({ ...base, preset: next as StoryRumblePresetId });
        };
        return (
            <div className="grid grid-cols-1 gap-3">
                <SelectField label={t("storyInspector.input.shape")} options={shapeOptions} value={shape} onChange={next => setShape(String(next))} />
                {payload.operation === "rumble" && (
                    <>
                        <FieldGrid cols={2}>
                            <NumberField
                                label={t("storyInspector.input.leftMotor")}
                                value={payload.strongMagnitude}
                                onChange={value => onChange({ ...payload, strongMagnitude: value === undefined ? undefined : Math.min(1, Math.max(0, value)) })}
                            />
                            <NumberField
                                label={t("storyInspector.input.rightMotor")}
                                value={payload.weakMagnitude}
                                onChange={value => onChange({ ...payload, weakMagnitude: value === undefined ? undefined : Math.min(1, Math.max(0, value)) })}
                            />
                        </FieldGrid>
                        <SecondsField label={t("storyInspector.field.duration")} value={payload.durationMs} onChange={durationMs => onChange({ ...payload, durationMs })} />
                        <ToggleField
                            label={t("storyInspector.input.waitForRumble")}
                            checked={payload.wait === true}
                            onChange={checked => onChange({ ...payload, wait: checked ? true : undefined })}
                        />
                    </>
                )}
            </div>
        );
    }

    if (payload.operation === "lock" || payload.operation === "unlock") {
        return (
            <SelectField
                label={t("storyInspector.input.state")}
                options={[
                    { value: "lock", label: t("story.enumValue.lock") },
                    { value: "unlock", label: t("story.enumValue.unlock") },
                ]}
                value={payload.operation}
                onChange={next => onChange({ action: "input", operation: next === "unlock" ? "unlock" : "lock" })}
            />
        );
    }

    const actionOptions: SelectOption[] = [
        { value: "", label: t("storyInspector.input.anyAction") },
        ...actions.map(action => ({ value: action.id, label: action.name })),
    ];
    // Keyed by scope and id together: two scopes may hold the same id-shaped word.
    const resultOptions: SelectOption[] = [
        { value: "", label: t("storyInspector.input.noResult") },
        ...(["scene", "saved", "persistent"] as const).flatMap(scope => variables[scope]
            .filter(option => option.valueType === "boolean")
            .map(option => ({ value: `${scope}:${option.id}`, label: option.name }))),
    ];
    const resultValue = payload.resultTarget ? `${payload.resultTarget.scope}:${payload.resultTarget.variableId}` : "";
    const setResult = (next: string) => {
        const split = next.indexOf(":");
        if (split < 0) {
            onChange({ ...payload, resultTarget: undefined });
            return;
        }
        onChange({ ...payload, resultTarget: makeVariableRef(next.slice(0, split) as StoryVariableScope, next.slice(split + 1)) });
    };
    return (
        <div className="grid grid-cols-1 gap-3">
            <SelectField
                label={t("storyInspector.input.action")}
                options={actionOptions}
                value={payload.actionId ?? ""}
                onChange={next => onChange({ ...payload, actionId: next ? String(next) : undefined })}
            />
            {payload.operation === "hold" && (
                <SecondsField
                    label={t("storyInspector.input.holdSeconds")}
                    value={payload.holdMs}
                    onChange={holdMs => onChange({ ...payload, holdMs: holdMs ?? 1000 })}
                />
            )}
            {payload.operation === "mash" && (
                <NumberField
                    label={t("storyInspector.input.pressCount")}
                    value={payload.count}
                    onChange={count => onChange({ ...payload, count: Math.max(1, Math.round(count ?? 1)) })}
                />
            )}
            <SecondsField
                label={t("storyInspector.input.timeout")}
                value={payload.timeoutMs}
                onChange={timeoutMs => onChange({ ...payload, timeoutMs })}
            />
            <SelectField label={t("storyInspector.input.result")} options={resultOptions} value={resultValue} onChange={next => setResult(String(next))} />
        </div>
    );
}

/**
 * A `/page` row: the page it opens and the variable its answer goes into.
 *
 * Every variable is offered, whatever its type: the page's result is converted to the variable's own
 * type when it is written (`coerceStoryPageResult`). A page this project no longer has stays
 * selectable, for the reason `QuitFields` gives.
 */
function PageActionEditor(props: {
    document: StoryDocument;
    sceneId: StorySceneId;
    payload: Extract<StoryActionPayload, { action: "page" }>;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const { payload, onChange } = props;
    const surfaces = useProjectSurfaces();
    const variables = useStoryVariableOptions(props.document, props.sceneId);
    const selected = payload.surfaceId;
    const pageOptions: SelectOption[] = [
        { value: "", label: t("storyInspector.control.quitPageUnset") },
        // Pages only: a Game UI is drawn in its slot and cannot be opened over the story.
        ...surfaces.filter(surface => surface.kind !== "stageSurface").map(surface => ({ value: surface.id, label: surface.name })),
        ...(selected && !surfaces.some(surface => surface.id === selected && surface.kind !== "stageSurface") ? [{ value: selected, label: selected }] : []),
    ];
    // Keyed by scope and id together, as the input rows' are: two scopes may hold the same id-shaped word.
    const resultOptions: SelectOption[] = [
        { value: "", label: t("storyInspector.input.noResult") },
        ...(["scene", "saved", "persistent"] as const).flatMap(scope => variables[scope]
            .map(option => ({ value: `${scope}:${option.id}`, label: option.name }))),
    ];
    const resultValue = payload.resultTarget ? `${payload.resultTarget.scope}:${payload.resultTarget.variableId}` : "";
    const setResult = (next: string) => {
        const split = next.indexOf(":");
        if (split < 0) {
            onChange({ ...payload, resultTarget: undefined });
            return;
        }
        onChange({ ...payload, resultTarget: makeVariableRef(next.slice(0, split) as StoryVariableScope, next.slice(split + 1)) });
    };
    return (
        <div className="flex max-w-sm flex-col gap-3">
            <SelectField
                label={t("storyInspector.control.pagePage")}
                options={pageOptions}
                value={selected}
                onChange={next => onChange({ ...payload, surfaceId: String(next) })}
            />
            <SelectField label={t("storyInspector.input.result")} options={resultOptions} value={resultValue} onChange={next => setResult(String(next))} />
            <div className="text-2xs text-fg-subtle">{t("storyInspector.control.pageHint")}</div>
        </div>
    );
}

function StoryActionBlueprintEditor(props: {
    payload: Extract<StoryActionPayload, { action: "blueprint" }>;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    const openBlueprint = useOpenBlueprintTarget();
    // The name the row reads as. Empty while the blueprint keeps the name it was created with, and
    // then the field shows what the row says instead - what the blueprint does - as its placeholder.
    const revision = useBlueprintDocumentRevision();
    const blueprintName = useStoryBlueprintNames();
    const storedName = useMemo(() => {
        if (!context || !isInitialized || !props.payload.blueprintId) return "";
        const blueprint = context.services.get<LocalBlueprintService>(Services.LocalBlueprint)
            .getBlueprintDocument().blueprints[props.payload.blueprintId];
        return blueprint && !isFactoryStoryBlueprintName(blueprint.name) ? blueprint.name : "";
        // `revision` is the document changing under the same service.
    }, [context, isInitialized, props.payload.blueprintId, revision]);
    const derivedName = !storedName && props.payload.blueprintId ? blueprintName?.(props.payload.blueprintId) ?? undefined : undefined;
    const handleOpen = useCallback((options?: BlueprintOpenOptions) => {
        if (!context || !isInitialized) return;
        const service = context.services.get<LocalBlueprintService>(Services.LocalBlueprint);
        let blueprintId = props.payload.blueprintId;
        const created = !blueprintId;
        if (!blueprintId) {
            blueprintId = service.ensureStoryActionBlueprint();
            props.onChange({ ...props.payload, blueprintId });
        }
        // The tab is named as the row reads, as Quick Open and search name it - so two rows' graphs
        // open in two tabs that say which is which.
        const title = storedName || derivedName || t("storyInspector.blueprint.storyActionTitle");
        // One just made is about to be written in, not read past, so its tab stays.
        openBlueprint({ blueprintId, ownerKind: "storyAction", title }, created ? { ...options, preview: false } : options);
    }, [context, derivedName, isInitialized, openBlueprint, props, storedName, t]);
    const handleName = useCallback((name: string) => {
        if (!context || !isInitialized) return;
        const service = context.services.get<LocalBlueprintService>(Services.LocalBlueprint);
        if (!props.payload.blueprintId) {
            // A name for a row with no blueprint yet makes the blueprint, under that name - the way
            // opening the card makes one.
            if (!name.trim()) return;
            const blueprintId = service.ensureStoryActionBlueprint({ displayName: name });
            props.onChange({ ...props.payload, blueprintId });
            return;
        }
        service.setStoryBlueprintName(props.payload.blueprintId, name);
    }, [context, isInitialized, props]);
    return (
        <Section title={t("storyInspector.section.blueprint")}>
            {/* The name lives in the blueprint document, not in this story's, so a freeze that
                leaves the story writable still leaves it read-only. */}
            <BeyondStoryDocumentClamp>
                <div className="mb-2 max-w-sm">
                    <TextField
                        label={t("storyInspector.blueprint.name")}
                        value={storedName}
                        placeholder={derivedName}
                        onChange={handleName}
                    />
                </div>
            </BeyondStoryDocumentClamp>
            <StoryActionBlueprintPreviewCard
                blueprintId={props.payload.blueprintId}
                onOpen={handleOpen}
            />
        </Section>
    );
}

function ActionPayloadFields(props: {
    block: StoryBlock;
    document: StoryDocument;
    sceneId: StorySceneId;
    payload: StoryActionPayload;
    characters: Character[];
    onChange: (payload: StoryBlock["payload"]) => void;
    /** Add a layer to the scene's stack and return its id. */
    onCreateLayer: () => string | null;
    /** Show the scene's layers - the live preview's layer view. */
    onManageLayers?: () => void;
}) {
    const { t } = useTranslation();
    const payload = props.payload;
    if (payload.action === "setBackground") {
        return (
            <BackgroundActionEditor
                payload={payload}
                onChange={props.onChange}
            />
        );
    }
    if (payload.action === "character") {
        return (
            <CharacterActionEditor
                payload={payload}
                storyId={props.document.id}
                sceneId={props.sceneId}
                scene={props.document.scenes[props.sceneId]}
                blockId={props.block.id}
                storyName={props.document.name}
                characters={props.characters}
                onChange={props.onChange}
            />
        );
    }
    if (payload.action === "audio") {
        return (
            <AudioActionEditor
                payload={payload}
                scene={props.document.scenes[props.sceneId] ?? null}
                blockId={props.block.id}
                onChange={props.onChange}
            />
        );
    }
    if (payload.action === "setVariable") {
        return <SetVariableEditor document={props.document} sceneId={props.sceneId} payload={payload} onChange={props.onChange} />;
    }
    if (payload.action === "blueprint") {
        return <StoryActionBlueprintEditor payload={payload} onChange={props.onChange} />;
    }
    if (payload.action === "plugin") {
        return <StoryPluginActionEditor payload={payload} onChange={props.onChange} />;
    }
    if (payload.action === "input") {
        return <InputActionEditor document={props.document} sceneId={props.sceneId} payload={payload} onChange={props.onChange} />;
    }
    if (payload.action === "page") {
        return <PageActionEditor document={props.document} sceneId={props.sceneId} payload={payload} onChange={props.onChange} />;
    }
    if (payload.action === "wait") {
        return (
            <div className="nl-field-grid nl-field-grid-2">
                <SelectField
                    label={t("storyInspector.field.mode")}
                    options={waitModeOptions(t)}
                    value={payload.mode}
                    onChange={mode => props.onChange({ ...payload, mode: mode as "duration" | "click" })}
                />
                {/* A click wait ends on the click; the compiler never reads a duration there, so the
                    field is not offered to be set for nothing. */}
                {payload.mode === "click" ? null : (
                    <SecondsField label={t("storyInspector.field.duration")} value={payload.durationMs} onChange={durationMs => props.onChange({ ...payload, durationMs })} />
                )}
            </div>
        );
    }
    if (payload.action === "image") {
        return (
            <div className="grid grid-cols-1 gap-3">
                <div className="nl-field-grid">
                    <SelectField
                        label={t("storyInspector.field.operation")}
                        options={imageOperationOptions(t)}
                        value={payload.operation}
                        onChange={operation => props.onChange({ ...payload, operation: operation as Extract<StoryActionPayload, { action: "image" }>["operation"] })}
                    />
                    <TextField label={t("storyInspector.image.imageName")} value={payload.objectName} onChange={objectName => props.onChange({ ...payload, objectName })} />
                    <StoryLayerField
                        document={props.document}
                        sceneId={props.sceneId}
                        blockId={props.block.id}
                        value={payload.layer}
                        onChange={layer => props.onChange({ ...payload, layer })}
                        onCreateLayer={props.onCreateLayer}
                        onManageLayers={props.onManageLayers}
                    />
                    <AssetField
                        label={t("storyInspector.image.imageAsset")}
                        assetType={AssetType.Image}
                        assetId={payload.assetId}
                        onChange={assetId => props.onChange({ ...payload, assetId })}
                        allowAssetSets
                    />
                    <ToggleField label={t("storyInspector.image.autoFit")} checked={Boolean(payload.autoFit)} onChange={autoFit => props.onChange({ ...payload, autoFit })} />
                </div>
                <TransformPresetEditor
                    value={payload.transform}
                    motionTargetKind="image"
                    previewAssetId={transformPreviewAssetId({ document: props.document, sceneId: props.sceneId, blockId: props.block.id }, props.characters, payload)}
                    motionLabel={`${payload.objectName || t("storyInspector.motionTarget.image")} ${payload.operation}`}
                    storyId={props.document.id}
                    sceneId={props.sceneId}
                    blockId={props.block.id}
                    storyName={props.document.name}
                    onChange={transform => props.onChange({ ...payload, transform })}
                />
                {/* Only where a transition acts. `image.char(src, transition)` is what plays one, and
                    a row that sets no source never calls it - a `show`/`hide` is a transform, and a
                    `create` declares an object nothing is looking at yet. Offering the editor on
                    those rows wrote a setting into the document that nothing would ever read. */}
                {payload.operation === "setSource" ? (
                    <TransitionEditor
                        value={payload.transition}
                        context="expression"
                        onChange={transition => props.onChange({ ...payload, transition })}
                    />
                ) : null}
            </div>
        );
    }
    if (payload.action === "displayable") {
        const resolvedTarget = resolveDisplayableTargetRef(props.document.scenes[props.sceneId], payload.target);
        return (
            <div className="grid grid-cols-1 gap-3">
                <FieldGrid cols={2}>
                    <SelectField
                        label={t("storyInspector.field.operation")}
                        options={displayableOperationOptions(t)}
                        value={payload.operation}
                        onChange={operation => props.onChange({
                            ...payload,
                            operation: operation as DisplayableActionPayload["operation"],
                        })}
                    />
                    <DisplayableTargetField
                        document={props.document}
                        sceneId={props.sceneId}
                        blockId={props.block.id}
                        target={payload.target}
                        characters={props.characters}
                        onChange={target => props.onChange({ ...payload, target })}
                    />
                </FieldGrid>
                {/* A raise carries no pose and no duration, so the bag editor is not shown for it -
                    a transform authored here would be stored and then never reach the stage. Ending a
                    loop is the same case for the same reason: it goes back to the pose the element
                    kept underneath, and there is nothing to state about where that is. */}
                {payload.operation === "bringToFront" || payload.operation === "stopLoop" ? null : (
                    <TransformPresetEditor
                        value={payload.transform}
                        motionTargetKind={resolvedTarget.kind ?? "image"}
                        previewAssetId={transformPreviewAssetId({ document: props.document, sceneId: props.sceneId, blockId: props.block.id }, props.characters, payload)}
                        motionLabel={`${resolvedTarget.label || t("storyInspector.motionTarget.displayable")} ${payload.operation}`}
                        storyId={props.document.id}
                        sceneId={props.sceneId}
                        blockId={props.block.id}
                        storyName={props.document.name}
                        onChange={transform => props.onChange({ ...payload, transform })}
                    />
                )}
            </div>
        );
    }
    if (payload.action === "text") {
        return (
            <div className="grid grid-cols-1 gap-3">
                <div className="nl-field-grid">
                    <SelectField
                        label={t("storyInspector.field.operation")}
                        options={textOperationOptions(t)}
                        value={payload.operation}
                        onChange={operation => props.onChange({ ...payload, operation: operation as Extract<StoryActionPayload, { action: "text" }>["operation"] })}
                    />
                    <TextField label={t("storyInspector.text.textName")} value={payload.objectName} onChange={objectName => props.onChange({ ...payload, objectName })} />
                    <StoryLayerField
                        document={props.document}
                        sceneId={props.sceneId}
                        blockId={props.block.id}
                        value={payload.layer}
                        onChange={layer => props.onChange({ ...payload, layer })}
                        onCreateLayer={props.onCreateLayer}
                        onManageLayers={props.onManageLayers}
                    />
                    <NumberField label={t("storyInspector.text.fontSize")} value={payload.fontSize} onChange={fontSize => props.onChange({ ...payload, fontSize })} />
                    <ColorTextField label={t("storyInspector.text.fontColor")} value={payload.fontColor ?? ""} fallback="#ffffff" onChange={fontColor => props.onChange({ ...payload, fontColor: fontColor || undefined })} />
                    {/* The outline is read by the combined op alone, so it is offered there and nowhere else. */}
                    {payload.operation === "setFont" ? (
                        <>
                            <NumberField
                                label={t("storyInspector.text.outlineWidth")}
                                value={payload.outline === null ? 0 : payload.outline?.width}
                                onChange={width => props.onChange({
                                    ...payload,
                                    outline: width === undefined
                                        ? undefined
                                        : width > 0
                                            ? { width: Math.min(width, STORY_TEXT_OUTLINE_MAX_WIDTH), color: payload.outline?.color ?? STORY_TEXT_OUTLINE_DEFAULT_COLOR }
                                            : null,
                                })}
                            />
                            <ColorTextField
                                label={t("storyInspector.text.outlineColor")}
                                value={payload.outline?.color ?? STORY_TEXT_OUTLINE_DEFAULT_COLOR}
                                onChange={color => props.onChange({ ...payload, outline: { width: payload.outline?.width ?? 1, color } })}
                            />
                        </>
                    ) : null}
                </div>
                {payload.operation === "create" || payload.operation === "setText" ? (
                    <LabeledTextarea label={t("storyInspector.text.text")} className="min-h-16" value={payload.text ?? ""} onChange={text => props.onChange({ ...payload, text })} />
                ) : null}
                <TransformPresetEditor
                    value={payload.transform}
                    motionTargetKind="text"
                    motionLabel={`${payload.objectName || t("storyInspector.motionTarget.text")} ${payload.operation}`}
                    storyId={props.document.id}
                    sceneId={props.sceneId}
                    blockId={props.block.id}
                    storyName={props.document.name}
                    onChange={transform => props.onChange({ ...payload, transform })}
                />
            </div>
        );
    }
    if (payload.action === "layer") {
        // Every op targets one of the scene's layers (built-in or its own) via the layer picker.
        // Z-index only applies to setZIndex; transform/show/hide animate.
        const showZIndex = payload.operation === "setZIndex";
        const showTransform = payload.operation === "transform" || payload.operation === "show" || payload.operation === "hide";
        const layerRefValue = layerActionTargetRef(payload.target, payload.objectName);
        const layerName = resolveStoryLayerRef(props.document.scenes[props.sceneId], layerRefValue).name || t("storyInspector.motionTarget.layer");
        return (
            <div className="grid grid-cols-1 gap-3">
                <div className="nl-field-grid">
                    <SelectField
                        label={t("storyInspector.field.operation")}
                        options={layerOperationOptions(t, payload.operation)}
                        value={payload.operation}
                        onChange={operation => props.onChange({ ...payload, operation: operation as Extract<StoryActionPayload, { action: "layer" }>["operation"] })}
                    />
                    <StoryLayerField
                        label={t("storyInspector.field.layer")}
                        document={props.document}
                        sceneId={props.sceneId}
                        blockId={props.block.id}
                        value={layerRefValue}
                        onChange={target => props.onChange({ ...payload, target })}
                        onCreateLayer={props.onCreateLayer}
                        onManageLayers={props.onManageLayers}
                    />
                    {showZIndex ? (
                        <NumberField label={t("storyInspector.layer.zIndex")} value={payload.zIndex} onChange={zIndex => props.onChange({ ...payload, zIndex })} />
                    ) : null}
                </div>
                {showZIndex ? <div className="text-2xs text-fg-subtle">{t("storyInspector.layer.zIndexRowHint")}</div> : null}
                {showTransform ? (
                    <TransformPresetEditor
                        value={payload.transform}
                        motionTargetKind="layer"
                        motionLabel={`${layerName} ${payload.operation}`}
                        storyId={props.document.id}
                        sceneId={props.sceneId}
                        blockId={props.block.id}
                        storyName={props.document.name}
                        onChange={transform => props.onChange({ ...payload, transform })}
                    />
                ) : null}
            </div>
        );
    }
    if (payload.action === "video") {
        // A play is the row that brings the clip on, so it is the one that reads a file - and it must
        // have one: a play with no file plays nothing. Every other operation addresses a clip by name,
        // so a file picked there would be a setting the compiler never reads.
        const plays = payload.operation === "play";
        // How the clip leaves, on the two rows that take it off the stage: a hide, and a play that
        // clears its clip away at the end. Shown as what the row will do, defaults included.
        const leaveFadeMs = videoLeaveFadeMs(payload);
        const waits = videoPlayWaits(payload);
        return (
            <div className="nl-field-grid">
                <SelectField
                    label={t("storyInspector.field.operation")}
                    options={videoOperationOptions(t)}
                    value={payload.operation}
                    onChange={operation => props.onChange({ ...payload, operation: operation as Extract<StoryActionPayload, { action: "video" }>["operation"] })}
                />
                {plays ? (
                    <AssetField
                        label={t("storyInspector.video.videoAsset")}
                        assetType={AssetType.Video}
                        assetId={payload.assetId}
                        onChange={assetId => props.onChange({ ...payload, assetId })}
                        allowAssetSets
                    />
                ) : null}
                <TextField label={t("storyInspector.video.videoName")} value={payload.objectName} onChange={objectName => props.onChange({ ...payload, objectName })} />
                {payload.operation === "seek" ? (
                    <SecondsField
                        label={t("storyInspector.video.seekTime")}
                        value={payload.timeMs}
                        onChange={timeMs => props.onChange({ ...payload, timeMs: timeMs === undefined ? undefined : Math.max(0, timeMs) })}
                    />
                ) : null}
                {plays ? (
                    // Each default is the absent value, so a row set back to it says nothing on its line.
                    <div>
                        <ToggleField
                            label={t("storyInspector.video.waitForEnd")}
                            checked={waits}
                            onChange={checked => props.onChange({ ...payload, waitForEnd: checked ? undefined : false })}
                        />
                        {waits ? <div className="mt-1 text-2xs text-fg-subtle">{t("storyInspector.video.skipHint")}</div> : null}
                    </div>
                ) : null}
                {plays ? (
                    <ToggleField
                        label={t("storyInspector.video.hideOnEnd")}
                        checked={videoPlayHidesOnEnd(payload)}
                        onChange={checked => props.onChange({ ...payload, hideOnEnd: checked ? undefined : false })}
                    />
                ) : null}
                {leaveFadeMs !== null ? (
                    <SelectField
                        label={t("storyInspector.video.leave")}
                        options={videoLeaveOptions(t)}
                        value={leaveFadeMs > 0 ? "fade" : "none"}
                        onChange={word => props.onChange({
                            ...payload,
                            // Each verb's own default is the absent value: a hide cuts unless it says
                            // otherwise, a hiding play fades. The other word is written down.
                            durationMs: payload.operation === "hide"
                                ? (word === "none" ? undefined : DEFAULT_VIDEO_LEAVE_FADE_MS)
                                : (word === "none" ? 0 : undefined),
                        })}
                    />
                ) : null}
                {leaveFadeMs !== null && leaveFadeMs > 0 ? (
                    <SecondsField
                        label={t("storyInspector.field.duration")}
                        value={leaveFadeMs}
                        onChange={durationMs => props.onChange({
                            ...payload,
                            durationMs: durationMs === undefined ? undefined : Math.max(0, durationMs),
                        })}
                    />
                ) : null}
                {plays ? (
                    <ToggleField label={t("storyInspector.field.muted")} checked={Boolean(payload.muted)} onChange={muted => props.onChange({ ...payload, muted })} />
                ) : null}
            </div>
        );
    }
    if (payload.action === "vfx") {
        return <VfxActionEditor payload={payload} onChange={props.onChange} />;
    }
    if (payload.action === "nvl") {
        return (
            <div className="grid grid-cols-1 gap-3">
                <div className="text-xs text-fg-subtle">{t("storyInspector.nvl.hint")}</div>
                <TransformPresetEditor
                    value={payload.transition}
                    motionTargetKind="layer"
                    motionLabel={t("storyInspector.nvl.motionLabel")}
                    storyId={props.document.id}
                    sceneId={props.sceneId}
                    blockId={props.block.id}
                    storyName={props.document.name}
                    onChange={transition => props.onChange({ ...payload, transition })}
                />
            </div>
        );
    }
    if (payload.action === "camera") {
        return (
            <CameraActionEditor
                payload={payload}
                storyId={props.document.id}
                sceneId={props.sceneId}
                blockId={props.block.id}
                storyName={props.document.name}
                onChange={props.onChange}
            />
        );
    }
    return null;
}

type AudioActionPayload = Extract<StoryActionPayload, { action: "audio" }>;

/** The knobs an audio row can carry. Names, not components - the table below is data, not layout. */
type AudioField = "track" | "name" | "asset" | "fade" | "volume" | "rate" | "loop" | "waitForEnd" | "muted" | "seekTime";

/**
 * Which fields each audio operation actually consumes.
 *
 * **One table, because the alternative was nine fields on all nine operations.** Picking "Stop sound"
 * used to show Seek Time, Volume, Rate, Loop and Muted - five controls the compiler never reads on
 * that row, so editing them looked like an edit and changed nothing. A declarative table is what
 * keeps this honest as the compiler moves: `compileAudioAction`'s switch and these rows are the same
 * list written twice, and a divergence is visible here rather than buried in inline ternaries.
 *
 * `track` sits only on the two operations that CREATE a handle. A later `/vol piano` addresses a
 * sound that already has a track, and the compiler reports a second, different one as a conflict
 * rather than honouring it - so offering the select there would be a control that cannot work.
 * `asset` follows the same rule for the same reason: the control family addresses by name.
 */
const AUDIO_OPERATION_FIELDS: Record<AudioActionPayload["operation"], readonly AudioField[]> = {
    setBgm: ["track", "asset", "fade", "volume", "loop"],
    playSound: ["track", "name", "asset", "fade", "volume", "rate", "loop", "waitForEnd"],
    stopSound: ["name", "fade"],
    pauseSound: ["name", "fade"],
    resumeSound: ["name", "fade"],
    setVolume: ["name", "volume", "fade"],
    setRate: ["name", "rate"],
    muteSound: ["name", "muted"],
    seekSound: ["name", "seekTime"],
};

/**
 * What an audio row uses for a field it leaves empty - the compiler's answers, shown greyed in the
 * empty box so the row reads as what it plays rather than as blanks. A fade left empty is a hard cut
 * (`rowFadeMs`), a volume the clip's full level (`resolveAudioTrackPlayback`), a rate normal speed and
 * a seek the start. Shown, never stored: the row keeps "not set", and an author who types a value
 * replaces it.
 */
export const AUDIO_ROW_DEFAULTS = Object.freeze({ fadeMs: 0, volume: 1, rate: 1, seekMs: 0 });

/** The bus an operation falls back to - the same split the compiler applies (`setBgm` is music). */
function audioRowFallbackChannel(operation: AudioActionPayload["operation"]): AudioTrackChannel {
    return operation === "setBgm" ? "bgm" : "sound";
}

/** The registry name a row addresses: `bgm` is reserved for the music channel (see BGM_OBJECT_NAME). */
function audioRowSoundName(payload: AudioActionPayload): string {
    return payload.operation === "setBgm"
        ? BGM_OBJECT_NAME
        : normalizeStageObjectName(payload.objectName || payload.assetId);
}

/** Every block of a scene in document order - the order the compiler walks, so first-match agrees. */
function* sceneBlocksInOrder(scene: StoryScene, blockIds: readonly StoryBlockId[]): Generator<StoryBlock> {
    for (const blockId of blockIds) {
        const block = scene.blocks[blockId];
        if (!block) {
            continue;
        }
        yield block;
        yield* sceneBlocksInOrder(scene, block.childrenIds);
    }
}

/**
 * The track this row's sound actually plays on - resolved by the compiler's own rule, so the bus
 * shown is the bus the game routes to.
 *
 * The rule has two arms because the compiler has two. A `/bgm` row builds a NEW handle and replaces
 * whatever was under the reserved name, so it answers from itself alone. Every other row addresses a
 * handle *by name*, and that handle is created once by whichever row reaches it first - routed to
 * that row's bus. So a later row inherits, and a later row that names a *different* track still
 * inherits (the compiler reports that as a conflict rather than honouring it). Showing the requested
 * track there would name a bus no playback ever uses.
 *
 * The scan is this scene only, first mention in document order - which is exactly the order the
 * compiler walks. A handle created in another scene is out of reach of any static scan, and falls
 * back to the operation's bus here for the same reason it does there.
 */
function resolveAudioRowTrack(
    tracks: readonly ProjectAudioTrack[],
    scene: StoryScene | null,
    payload: AudioActionPayload,
    blockId: StoryBlockId,
): ProjectAudioTrack {
    if (payload.operation === "setBgm") {
        return resolveAudioTrack(tracks, payload.audioTrackId, "bgm");
    }
    if (scene) {
        const name = audioRowSoundName(payload);
        for (const block of sceneBlocksInOrder(scene, scene.rootBlockIds)) {
            if (block.disabled || block.kind !== "action" || block.payload.action !== "audio") {
                continue;
            }
            const creator = block.payload;
            if (creator.operation !== "setBgm" && creator.operation !== "playSound") {
                continue;
            }
            if (audioRowSoundName(creator) !== name) {
                continue;
            }
            // This row IS the creator - fall through and answer from its own field, so an edit to the
            // select updates the readout instead of reading back the value it just replaced.
            return block.id === blockId
                ? resolveAudioTrack(tracks, payload.audioTrackId, "sound")
                : resolveAudioTrack(tracks, creator.audioTrackId, audioRowFallbackChannel(creator.operation));
        }
    }
    return resolveAudioTrack(tracks, payload.audioTrackId, "sound");
}

/**
 * The audio row's editor.
 *
 * Two things it carries rather than explains. The field grid shows only what the chosen operation
 * consumes, from {@link AUDIO_OPERATION_FIELDS}. And the status line under it says where this row's
 * sound goes - the bus chain, then the player slider that governs it - which is the one thing about
 * the row that no field on screen can show. See {@link audioBusStatusLine}. Values only, one line,
 * no labels.
 */
export function AudioActionEditor(props: {
    payload: AudioActionPayload;
    scene: StoryScene | null;
    blockId: StoryBlockId;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const payload = props.payload;
    const tracks = useProjectAudioTracks();
    const fields = AUDIO_OPERATION_FIELDS[payload.operation] ?? [];
    const has = (field: AudioField): boolean => fields.includes(field);

    const track = resolveAudioRowTrack(tracks, props.scene, payload, props.blockId);
    const trackOptions: SelectOption[] = [
        {
            value: "",
            label: t("storyInspector.audio.trackDefault", {
                name: audioTrackDisplayName(resolveAudioTrack(tracks, undefined, audioRowFallbackChannel(payload.operation)), t),
            }),
        },
        ...tracks.map(entry => ({ value: entry.id, label: audioTrackDisplayName(entry, t) })),
    ];
    const status = audioBusStatusLine(t, tracks, track.id, audioRowFallbackChannel(payload.operation));

    return (
        <div className="grid grid-cols-1 gap-3">
            <div className="nl-field-grid">
                <SelectField
                    label={t("storyInspector.field.operation")}
                    options={audioOperationOptions(t)}
                    value={payload.operation}
                    onChange={operation => props.onChange({ ...payload, operation: operation as AudioActionPayload["operation"] })}
                />
                {has("track") ? (
                    <SelectField
                        label={t("storyInspector.audio.track")}
                        options={trackOptions}
                        value={payload.audioTrackId ?? ""}
                        onChange={value => props.onChange({ ...payload, audioTrackId: String(value) || undefined })}
                    />
                ) : null}
                {has("name") ? (
                    <TextField
                        label={t("storyInspector.audio.soundName")}
                        value={payload.objectName ?? ""}
                        onChange={objectName => props.onChange({ ...payload, objectName })}
                    />
                ) : null}
                {has("asset") ? (
                    <AssetField
                        label={payload.operation === "setBgm" ? t("storyInspector.audio.bgmAsset") : t("storyInspector.audio.soundAsset")}
                        assetType={AssetType.Audio}
                        assetId={payload.assetId}
                        allowAssetSets
                        onChange={assetId => props.onChange({ ...payload, assetId })}
                    />
                ) : null}
                {has("fade") ? (
                    <SecondsField
                        label={t("storyInspector.audio.fade")}
                        value={payload.fadeMs}
                        placeholderMs={AUDIO_ROW_DEFAULTS.fadeMs}
                        onChange={fadeMs => props.onChange({ ...payload, fadeMs: fadeMs === undefined ? undefined : Math.max(0, fadeMs) })}
                    />
                ) : null}
                {has("seekTime") ? (
                    <SecondsField
                        label={t("storyInspector.audio.seekTime")}
                        value={payload.timeMs}
                        placeholderMs={AUDIO_ROW_DEFAULTS.seekMs}
                        onChange={timeMs => props.onChange({ ...payload, timeMs: timeMs === undefined ? undefined : Math.max(0, timeMs) })}
                    />
                ) : null}
                {has("volume") ? (
                    <NumberField
                        label={t("storyInspector.audio.volume")}
                        value={payload.volume}
                        placeholder={AUDIO_ROW_DEFAULTS.volume}
                        // Clamped on commit: a gain node takes 0..1, and an authored 3 used to be
                        // stored, shown back, and silently floored by the engine. Nothing in the mixer
                        // amplifies either - a bus attenuates - so 1 is the loudest a clip can be.
                        onChange={volume => props.onChange({ ...payload, volume: volume === undefined ? undefined : Math.min(1, Math.max(0, volume)) })}
                    />
                ) : null}
                {has("rate") ? (
                    <NumberField
                        label={t("storyInspector.audio.rate")}
                        value={payload.rate}
                        placeholder={AUDIO_ROW_DEFAULTS.rate}
                        onChange={rate => props.onChange({ ...payload, rate: rate === undefined ? undefined : Math.max(0, rate) })}
                    />
                ) : null}
                {has("loop") ? (
                    <ToggleField
                        label={t("storyInspector.audio.loop")}
                        // The resolved answer, not the raw field: a row on a non-looping track whose
                        // box read "on" because the field is empty would be lying about the game.
                        checked={payload.loop ?? track.loop}
                        onChange={loop => props.onChange({ ...payload, loop })}
                    />
                ) : null}
                {has("waitForEnd") ? (
                    <ToggleField
                        label={t("storyInspector.audio.waitForEnd")}
                        // Off for a looping clip whatever the row stores: a loop never ends, so a
                        // box reading "on" would promise a wait that cannot happen.
                        checked={(payload.loop ?? track.loop) ? false : payload.waitForEnd === true}
                        disabled={Boolean(payload.loop ?? track.loop)}
                        onChange={waitForEnd => props.onChange({ ...payload, waitForEnd })}
                    />
                ) : null}
                {has("muted") ? (
                    <ToggleField
                        label={t("storyInspector.field.muted")}
                        checked={Boolean(payload.muted)}
                        onChange={muted => props.onChange({ ...payload, muted })}
                    />
                ) : null}
            </div>
            <div className="text-2xs tabular-nums text-fg-subtle">{status}</div>
        </div>
    );
}

type VfxActionPayload = Extract<StoryActionPayload, { action: "vfx" }>;

const vfxOperationOptions = (t: TFunc): SelectOption[] => [
    { value: "create", label: t("common.create") },
    { value: "show", label: t("common.show") },
    { value: "hide", label: t("common.hide") },
    { value: "pause", label: t("storyInspector.vfxOperation.pause") },
    { value: "resume", label: t("storyInspector.vfxOperation.resume") },
    { value: "setRate", label: t("storyInspector.vfxOperation.setRate") },
];

/**
 * Blend mode, named by the MATERIAL it belongs to rather than by the CSS keyword.
 *
 * An author picking here is not expressing a preference, they are declaring which production route
 * their clip came down: glow rendered on black has to be added, shadow rendered on white has to be
 * subtracted, and a clip that is simply opaque covers. Naming the routes is what makes the choice
 * answerable without a paragraph of explanation - the keyword alone tells someone who already knows
 * the answer.
 *
 * None of the options carries an alpha channel through, which is why `normal` names an opaque clip
 * rather than a transparent one: WebKit discards a WebM's alpha and composites the RGB plane
 * opaquely on iOS and macOS Safari, while every Chromium target honours it. See the `blendMode`
 * field on the `vfx` payload in `@shared/types/story/document.ts` for the measurement.
 */
const vfxBlendOptions = (t: TFunc): SelectOption[] => [
    { value: "normal", label: t("storyInspector.vfxBlend.normal") },
    { value: "screen", label: t("storyInspector.vfxBlend.screen") },
    { value: "multiply", label: t("storyInspector.vfxBlend.multiply") },
    { value: "lighten", label: t("storyInspector.vfxBlend.lighten") },
    { value: "color-dodge", label: t("storyInspector.vfxBlend.colorDodge") },
    { value: "overlay", label: t("storyInspector.vfxBlend.overlay") },
];

const vfxFitOptions = (t: TFunc): SelectOption[] => [
    { value: "cover", label: t("storyInspector.vfxFit.cover") },
    { value: "contain", label: t("storyInspector.vfxFit.contain") },
    { value: "fill", label: t("storyInspector.vfxFit.fill") },
];

/**
 * An ambience overlay's knobs. Two things the layout carries rather than explains:
 *  - the placement knobs (clip, blend, opacity, fit, z, loop) only appear on the row that CREATES the
 *    overlay - a later `/hide petals` row cannot change how it composites;
 *  - blend is absent on a seed, which is not a knob withheld but a question with one answer: a baked
 *    clip is lit particles on black and has to be screened. Offering the choice would let an author
 *    pick the one setting that turns their weather into a black rectangle;
 *  - there is no transform section at all, because a `Vfx` is not a Displayable and has no transform
 *    pipeline to offer.
 */
function VfxActionEditor(props: { payload: VfxActionPayload; onChange: (payload: StoryBlock["payload"]) => void }) {
    const { t } = useTranslation();
    const payload = props.payload;
    const isCreate = payload.operation === "create";
    const isShow = payload.operation === "show";
    // A create row reveals nothing, so it has no fade: the duration belongs to the rows that change
    // the picture.
    const fades = isShow || payload.operation === "hide";
    return (
        <Section title={t("storyInspector.section.vfx")}>
            <FieldGrid cols={2}>
                <SelectField
                    label={t("storyInspector.field.operation")}
                    options={vfxOperationOptions(t)}
                    value={payload.operation}
                    onChange={operation => props.onChange({ ...payload, operation: operation as VfxActionPayload["operation"] })}
                />
                <TextField
                    label={t("storyInspector.vfx.name")}
                    value={payload.objectName}
                    onChange={objectName => props.onChange({ ...payload, objectName })}
                />
                {isCreate ? (
                    <>
                        <SelectField
                            label={t("storyInspector.vfx.source")}
                            options={vfxSourceOptions(t)}
                            value={payload.seed?.seed ?? VFX_CLIP_SOURCE}
                            onChange={source => props.onChange(withVfxSource(payload, String(source)))}
                        />
                        {payload.seed ? null : (
                            <AssetField
                                label={t("storyInspector.vfx.clip")}
                                assetType={AssetType.Video}
                                assetId={payload.assetId}
                                onChange={assetId => props.onChange({ ...payload, assetId })}
                                allowAssetSets
                            />
                        )}
                        {payload.seed ? null : (
                            <SelectField
                                label={t("storyInspector.vfx.blendMode")}
                                options={vfxBlendOptions(t)}
                                value={payload.blendMode ?? "normal"}
                                onChange={blendMode => props.onChange({ ...payload, blendMode: blendMode as VfxActionPayload["blendMode"] })}
                            />
                        )}
                        <NumberField
                            label={t("storyInspector.vfx.opacity")}
                            value={payload.opacity}
                            onChange={opacity => props.onChange({ ...payload, opacity: opacity === undefined ? undefined : Math.min(1, Math.max(0, opacity)) })}
                        />
                        <SelectField
                            label={t("storyInspector.vfx.fit")}
                            options={vfxFitOptions(t)}
                            value={payload.fit ?? "cover"}
                            onChange={fit => props.onChange({ ...payload, fit: fit as VfxActionPayload["fit"] })}
                        />
                        <NumberField
                            label={t("storyInspector.vfx.zIndex")}
                            value={payload.zIndex}
                            onChange={zIndex => props.onChange({ ...payload, zIndex })}
                        />
                        <ToggleField
                            label={t("storyInspector.vfx.loop")}
                            checked={payload.loop !== false}
                            onChange={loop => props.onChange({ ...payload, loop })}
                        />
                    </>
                ) : null}
                {isShow ? (
                    <NumberField
                        label={t("storyInspector.vfx.showOpacity")}
                        value={payload.opacity}
                        onChange={opacity => props.onChange({ ...payload, opacity: opacity === undefined ? undefined : Math.min(1, Math.max(0, opacity)) })}
                    />
                ) : null}
                {isCreate || payload.operation === "setRate" ? (
                    <NumberField
                        label={t("storyInspector.vfx.rate")}
                        value={payload.rate}
                        onChange={rate => props.onChange({ ...payload, rate: rate === undefined ? undefined : Math.max(0, rate) })}
                    />
                ) : null}
                {isShow ? (
                    <NumberField
                        label={t("storyInspector.vfx.showRate")}
                        value={payload.rate}
                        onChange={rate => props.onChange({ ...payload, rate: rate === undefined ? undefined : Math.max(0, rate) })}
                    />
                ) : null}
                {fades ? (
                    <SecondsField
                        label={t("storyInspector.vfx.fade")}
                        value={payload.durationMs}
                        onChange={durationMs => props.onChange({ ...payload, durationMs: durationMs === undefined ? undefined : Math.max(0, durationMs) })}
                    />
                ) : null}
                {fades ? (
                    <EasingField
                        t={t}
                        value={payload.easing}
                        onChange={easing => props.onChange({ ...payload, easing })}
                    />
                ) : null}
            </FieldGrid>
            {isCreate && payload.seed ? (
                <WeatherSeedFields
                    seed={payload.seed.seed}
                    params={payload.seed.params}
                    onChange={params => props.onChange({ ...payload, seed: { seed: payload.seed!.seed, ...(params ? { params } : {}) } })}
                />
            ) : null}
        </Section>
    );
}

/** The value the source select carries when the overlay plays a clip the author imported. */
const VFX_CLIP_SOURCE = "clip";

function vfxSourceOptions(t: TFunc): SelectOption[] {
    return [
        { value: VFX_CLIP_SOURCE, label: t("storyInspector.vfx.sourceClip") },
        ...WEATHER_SEED_IDS.map(id => ({ value: id, label: t(`story.enumValue.${id}` as TranslationKey) })),
    ];
}

/**
 * Switch an overlay between a clip and a weather seed.
 *
 * The other source is CLEARED rather than left behind: the payload documents the two as mutually
 * exclusive, and a stale `assetId` sitting under a seed would be a source no control shows and the
 * compiler might still read. Switching between two seeds keeps no parameters either - they mean
 * different things per seed, and carrying a rain streak into snow would produce a look the panel
 * cannot explain.
 */
function withVfxSource(payload: VfxActionPayload, source: string): VfxActionPayload {
    const next = { ...payload };
    delete next.seed;
    delete next.assetId;
    if (source === VFX_CLIP_SOURCE) {
        return next;
    }
    return { ...next, seed: { seed: source as WeatherSeedId } };
}

/**
 * The tunable numbers of one weather seed.
 *
 * Derived from the seed table rather than listed here, so a parameter added there appears without
 * this file changing - the same rule the transform channel list follows. A value equal to the seed's
 * own default is not stored: the row then reads as "snow", and an author who never touched a slider
 * has no numbers in their document to migrate later.
 */
function WeatherSeedFields(props: {
    seed: WeatherSeedId;
    params: Partial<Record<WeatherParamKey, number>> | undefined;
    onChange: (params: Partial<Record<WeatherParamKey, number>> | undefined) => void;
}) {
    const { t } = useTranslation();
    const resolved = resolveWeatherParams({ seed: props.seed, ...(props.params ? { params: props.params } : {}) });
    const set = (key: WeatherParamKey, value: number | undefined) => {
        const next = { ...(props.params ?? {}) };
        const spec = WEATHER_PARAMS[key];
        if (value === undefined) {
            delete next[key];
        } else {
            next[key] = Math.min(spec.max, Math.max(spec.min, value));
        }
        props.onChange(Object.keys(next).length > 0 ? next : undefined);
    };
    return (
        <>
            <WeatherSeedPreview seed={props.seed} params={props.params} />
            <div className="space-y-2">
                {weatherParamsOf(props.seed).map(key => (
                    <WeatherParamRow
                        key={key}
                        label={t(`storyInspector.weather.${key}` as TranslationKey)}
                        spec={WEATHER_PARAMS[key]}
                        value={resolved[key]}
                        onChange={value => set(key, value)}
                    />
                ))}
            </div>
        </>
    );
}

/**
 * One tunable number of a seed: the figure, and the range it lives in.
 *
 * Two controls for one value because there are two questions. An author who knows the number types
 * it; an author looking for it drags, and watches the preview above answer. Both read the same
 * draft, so they cannot print different figures mid-gesture, and the document is written once when
 * the drag settles ({@link useSliderDraft}) - hanging the write on every pointer move is the
 * mistake that buried the undo stack three times before that hook existed.
 *
 * Typing is the same gesture and now ends the same way: the box hands its number over on blur or on
 * Enter, not per keystroke. `120` typed into a density used to be three edits - 1, then 12, then
 * 120 - and each was a different clip for Studio to go and encode, so the figure the author was
 * waiting to see queued behind two they never meant to ask for. Studio drops the abandoned ones now
 * - a bake carries the claim of whoever asked for it - but the cheapest bake is the one never
 * submitted.
 *
 * The track carries the seed table's own `step`, so a drag lands on the increments every other
 * surface offers for this parameter. A value already off that grid - rain's `sizeNear` default of
 * 2.4 against a step of 1, or anything typed into the box - would otherwise leave the thumb
 * standing at 2 while the box read 2.4, so the track goes continuous for exactly as long as that is
 * true and the row snaps each move itself. Typing stays unsnapped: the box is the way to a value
 * between two increments, and the renderer takes one for every parameter there is. `fallSpeed` used
 * to be the exception - it was rounded before the field was laid out - and that was the bug behind
 * "the slider does nothing until it does everything": rounding the BASE made the smallest possible
 * change a doubling. Only each particle's own count of fall-lengths has to be whole, and it is
 * rounded where it is derived.
 *
 * The snap belongs to the MOVE, not to the commit. `Slider` also commits on `keyup`, and a `Tab`
 * that lands on the track releases its key there - so snapping at commit time would rewrite a
 * stored 2.4 as 2 for an author who only tabbed past the control and never touched it.
 */
function WeatherParamRow(props: {
    label: string;
    spec: WeatherParamSpec;
    value: number;
    onChange: (value: number | undefined) => void;
}) {
    const spec = props.spec;
    const onGrid = onWeatherParamGrid(props.value, spec);
    const draft = useSliderDraft(props.value, props.onChange);
    return (
        <div className="flex items-center gap-2">
            <FieldLabel as="span" className="mb-0 w-20 shrink-0 truncate">{props.label}</FieldLabel>
            <NumericDraftEnhancedInput
                committedDisplay={String(draft.value)}
                commitOn="blur"
                // The thumb follows what is being typed, so the two controls still cannot print
                // different figures - it is only the WRITE that waits for the end of the gesture.
                onDraftNumber={draft.onValueChange}
                onFiniteNumber={draft.onValueCommit}
                onEmpty={() => {
                    draft.clear();
                    props.onChange(undefined);
                }}
                type="text"
                inputMode="decimal"
                aria-label={props.label}
                popoverWhenNarrow={false}
                // Width only: the height, the border and the type scale are the shared input's, so
                // the box sits at the same 36px as the fields above it in this section rather than
                // opening a denser dialect halfway down one panel.
                className="w-14 shrink-0"
                inputClassName="px-1.5 text-right"
            />
            <Slider
                className="min-w-0 flex-1"
                min={spec.min}
                max={spec.max}
                step={onGrid ? spec.step : "any"}
                value={draft.value}
                aria-label={props.label}
                onValueChange={value => draft.onValueChange(snapWeatherParam(value, spec))}
                onValueCommit={draft.onValueCommit}
            />
        </div>
    );
}

/** The three channels of `PuppetState` a character row can address, and which list fills each one. */
type PuppetChannel = "motion" | "expression" | "skin";

const PUPPET_CHANNEL_LABEL: Record<PuppetChannel, TranslationKey> = {
    motion: "storyInspector.character.puppetMotion",
    expression: "storyInspector.character.puppetExpression",
    skin: "storyInspector.character.puppetSkin",
};

/**
 * Blank means the engine's `null` on every channel, but `null` does not *look* the same on each: a
 * cleared motion is the model at rest, a cleared expression is whatever the motion and skin make, a
 * cleared skin is the model's own default. Naming the outcome is the difference between a field that
 * reads as unfilled and one that reads as a choice.
 */
const PUPPET_CHANNEL_NONE: Record<PuppetChannel, TranslationKey> = {
    motion: "storyInspector.character.puppetNone",
    expression: "storyInspector.character.puppetNone",
    skin: "storyInspector.character.puppetSkinDefault",
};

/**
 * The control for one puppet channel: the names the model reported, the model itself, and where the
 * list came from.
 *
 * The reason this is not a plain text field. A puppet's motions, expressions and skins are named by
 * the model, not enumerated in the project — so for a while the honest control looked like free text,
 * and the author typed a name from memory that nothing could check. That stopped being true when the
 * engine's `PuppetInstance.describe()` landed and `PuppetDescriptionService` began mounting the
 * author's own runtime to ask: the names exist, in the editor, synchronously, and every other action
 * in this inspector picks from a list.
 *
 * It still degrades to free text, per field and not per model — a skeleton with eleven animations and
 * no expressions gets a list for its animations and a text box for its face — because a backend is
 * free to implement no `describe()` at all and a project written on one machine opens on another that
 * never installed the runtime. The status line is what tells those two apart; without it "no options"
 * and "not asked" look identical.
 */
function PuppetChannelControl(props: {
    character: Character;
    channel: PuppetChannel;
    value: string;
    onChange: (value: string) => void;
}) {
    const { t } = useTranslation();
    const appearance = props.character.profile.appearance;
    const puppet = appearance.getPuppet();
    // Memoised on the puppet's individual fields: the appearance object is mutable and keeps the same
    // reference across an edit, so depending on it alone would never re-ask.
    const request = useMemo(
        () => puppetDescriptionRequestFor(appearance),
        [appearance, puppet?.assetId, puppet?.backend, puppet?.entry, puppet?.options, puppet?.size],
    );
    const { result, loading, refresh } = usePuppetDescription(request);
    const description = result?.status === "ok" ? result.description : null;
    const available = props.channel === "motion"
        ? description?.motions
        : props.channel === "expression"
            ? description?.expressions
            : description?.skins;

    const placeholder = t(PUPPET_CHANNEL_NONE[props.channel]);
    // A name the model no longer lists is kept at the head of the options rather than dropped, so a
    // re-exported model shows the author what went missing instead of silently rewriting the row.
    const names = puppetChoiceOptions(available ?? [], props.value || null);
    const options: SelectOption[] | undefined = names.length > 0
        ? [
            { value: "", label: placeholder },
            // A motion is named by its file where Studio could read one, with the stored name beside it.
            ...names.map(name => puppetNameOption(name, props.channel === "motion" ? description?.motionLabels : undefined)),
        ]
        : undefined;

    /** The state the preview is put in: the character's resting pose with this row's channel applied. */
    const previewState = useMemo(() => ({
        ...appearance.getPuppetDefaultState(),
        [props.channel]: props.value || null,
    }), [appearance, props.channel, props.value]);

    return (
        <div className="grid grid-cols-1 gap-2">
            <div className="max-w-sm">
                <TextField
                    label={t(PUPPET_CHANNEL_LABEL[props.channel])}
                    value={props.value}
                    placeholder={placeholder}
                    options={options}
                    onChange={props.onChange}
                />
            </div>
            <PuppetPreview request={request} state={previewState} />
            {request ? (
                <div className="flex items-center gap-2 text-2xs text-fg-subtle">
                    <span className="min-w-0 flex-1 truncate">
                        {loading
                            ? t("characters.editor.puppet.describing")
                            : t(puppetDescribeStatusKey(result?.status === "unavailable" ? result.reason : null))}
                    </span>
                    <button
                        type="button"
                        className="rounded-md p-1 text-fg-muted transition-colors hover:bg-fill hover:text-fg"
                        aria-label={t("characters.editor.puppet.redescribe")}
                        data-tip={t("characters.editor.puppet.redescribe")}
                        onClick={refresh}
                    >
                        <RefreshCw className={`h-3 w-3${loading ? " animate-spin" : ""}`} />
                    </button>
                </div>
            ) : null}
        </div>
    );
}

/**
 * One parameter's value: a slider for feel, a box for a number you can name, and the range beside
 * them.
 *
 * Its own component only so the drag can hold a draft ({@link useSliderDraft}). Both controls read
 * that draft, or the box would print the committed number while the slider showed the one under the
 * pointer. The write lands once, when the drag ends - before this, every pointer move wrote the
 * document and a single drag left dozens of undo entries behind it.
 *
 * The box waits the same way, for blur or Enter: a number typed digit by digit is one decision, and
 * the rig should be posed by the figure the author meant rather than by each prefix of it.
 */
function PuppetParamValue(props: {
    spec: { min: number; max: number } | undefined;
    value: number;
    onCommit: (next: number) => void;
}) {
    const spec = props.spec;
    const draft = useSliderDraft(props.value, props.onCommit);
    return (
        <div className="mt-1.5 flex items-center gap-2">
            {spec ? (
                <Slider
                    className="min-w-0 flex-1"
                    min={spec.min}
                    max={spec.max}
                    // A rig parameter is continuous and its range may be a fraction of one unit, so
                    // the step is derived from the range, not left at 1.
                    step={Math.max((spec.max - spec.min) / 200, 0.001)}
                    value={draft.value}
                    onValueChange={draft.onValueChange}
                    onValueCommit={draft.onValueCommit}
                />
            ) : null}
            <NumericDraftEnhancedInput
                committedDisplay={String(draft.value)}
                commitOn="blur"
                onDraftNumber={draft.onValueChange}
                onFiniteNumber={draft.onValueCommit}
                onEmpty={() => draft.onValueCommit(0)}
                type="text"
                inputMode="decimal"
                popoverWhenNarrow={false}
                // The box belongs to the field, not to the `<input>` inside it: the field already
                // draws a border, a radius and a background, so repeating them on the input drew a
                // second box inside the first. Only the height (`sm`, this row is dense) and the
                // text alignment are this call site's to say.
                className={`h-7 min-h-7 text-xs ${spec ? "w-14 shrink-0" : "min-w-0 flex-1"}`}
                inputClassName="px-1.5 text-right"
            />
            {spec ? (
                // The range the model gave. Without it the slider is a knob with no scale -
                // `-30…30` says what dragging it all the way will do.
                <span className="shrink-0 text-2xs tabular-nums text-fg-subtle">{spec.min}…{spec.max}</span>
            ) : null}
        </div>
    );
}

/**
 * The numeric-parameter rows of a `setParams` block.
 *
 * A parameter is the one free channel a model describes with a *shape* — an id, a range and a default
 * — which is why it earns controls rather than a text box: the id is picked from what the model
 * reported, and the value rides a slider that cannot leave the range. Where the model said nothing,
 * both degrade (a text id, an unbounded number) rather than disappearing.
 *
 * The row holds a **map**, not one pair, because one authorial gesture is several parameters — turning
 * a head is three of them moving together. `Puppet.setParam` merges, so the compiler emitting one call
 * per entry is exactly equivalent to the row's intent.
 */
function PuppetParamRows(props: {
    character: Character;
    params: Record<string, number>;
    onChange: (params: Record<string, number>) => void;
}) {
    const { t } = useTranslation();
    const appearance = props.character.profile.appearance;
    const puppet = appearance.getPuppet();
    const request = useMemo(
        () => puppetDescriptionRequestFor(appearance),
        [appearance, puppet?.assetId, puppet?.backend, puppet?.entry, puppet?.options, puppet?.size],
    );
    const { result, loading, refresh } = usePuppetDescription(request);
    const specs = result?.status === "ok" ? result.description.params : [];
    const entries = Object.entries(props.params);

    /** Rename a key while keeping its position, so the list does not reorder under the author's cursor. */
    const renameKey = (from: string, to: string) => {
        const next: Record<string, number> = {};
        for (const [id, value] of entries) {
            next[id === from ? to : id] = value;
        }
        delete next[""];
        props.onChange(next);
    };

    /** The first id the model reported that this row does not already carry. */
    const nextUnusedId = specs.find(spec => !(spec.id in props.params));

    return (
        <div className="grid grid-cols-1 gap-2">
            {entries.length === 0 ? (
                <div className="text-xs text-fg-subtle">{t("storyInspector.character.puppetNoParams")}</div>
            ) : null}
            {entries.map(([id, value]) => {
                const spec = specs.find(entry => entry.id === id);
                // Ids the model listed, plus this row's own even when the model no longer lists it, minus
                // the ones already spoken for on other rows - picking a duplicate would silently merge two.
                const options: SelectOption[] | undefined = specs.length > 0
                    ? [
                        ...(spec ? [] : [{ value: id, label: id }]),
                        ...specs.filter(entry => entry.id === id || !(entry.id in props.params)).map(entry => ({ value: entry.id, label: entry.id })),
                    ]
                    : undefined;
                return (
                    // Two lines per parameter, not one. The inspector is a ~360px column, and an
                    // id + slider + number + delete on one row overflowed it: the id select collapsed
                    // to its chevron, the number field left the panel, and the whole pane grew a
                    // horizontal scrollbar. `min-w-0` on each flex child is the other half of the fix -
                    // a flex item's default `min-width:auto` refuses to shrink below its content.
                    <div key={id} className="rounded-md border border-edge-subtle p-1.5">
                        <div className="flex items-end gap-1.5">
                            <div className="min-w-0 flex-1">
                                <TextField
                                    label={t("storyInspector.character.puppetParamId")}
                                    value={id}
                                    options={options}
                                    onChange={next => renameKey(id, next.trim())}
                                />
                            </div>
                            <button
                                type="button"
                                className="mb-1 shrink-0 rounded-md p-1 text-fg-subtle transition-colors hover:bg-fill hover:text-fg"
                                aria-label={t("storyInspector.character.puppetParamRemove")}
                                data-tip={t("storyInspector.character.puppetParamRemove")}
                                onClick={() => {
                                    const next = { ...props.params };
                                    delete next[id];
                                    props.onChange(next);
                                }}
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                        <PuppetParamValue
                            spec={spec}
                            value={value}
                            onCommit={next => props.onChange({ ...props.params, [id]: next })}
                        />
                    </div>
                );
            })}
            <div className="flex items-center gap-2">
                <button
                    type="button"
                    className="rounded-md border border-edge px-2 py-1 text-2xs text-fg-muted transition-colors hover:bg-fill hover:text-fg"
                    onClick={() => props.onChange({
                        ...props.params,
                        // The model's own default for the parameter, which is the value that changes
                        // nothing - so a freshly added row is visible without having moved the model yet.
                        [nextUnusedId?.id ?? ""]: nextUnusedId?.default ?? 0,
                    })}
                    // Every id the model has is already on the row, and an un-described model has no id
                    // to invent - in both cases there is nothing left to add.
                    disabled={specs.length > 0 && !nextUnusedId}
                >
                    {t("storyInspector.character.puppetParamAdd")}
                </button>
                <span className="min-w-0 flex-1 truncate text-2xs text-fg-subtle">
                    {loading
                        ? t("characters.editor.puppet.describing")
                        : t(puppetDescribeStatusKey(result?.status === "unavailable" ? result.reason : null))}
                </span>
                <button
                    type="button"
                    className="rounded-md p-1 text-fg-muted transition-colors hover:bg-fill hover:text-fg"
                    aria-label={t("characters.editor.puppet.redescribe")}
                    data-tip={t("characters.editor.puppet.redescribe")}
                    onClick={refresh}
                >
                    <RefreshCw className={`h-3 w-3${loading ? " animate-spin" : ""}`} />
                </button>
            </div>
        </div>
    );
}

type CharacterActionPayload = Extract<StoryActionPayload, { action: "character" }>;

/** Exported for `storyPuppetRowInspector.test`, which renders the character rows on their own. */
export function CharacterActionEditor(props: {
    payload: CharacterActionPayload;
    storyId: string;
    sceneId: StorySceneId;
    /** The row's scene, for the look already on stage before it. */
    scene?: StoryScene;
    blockId: string;
    storyName: string;
    characters: Character[];
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const payload = props.payload;
    const onChange = props.onChange;
    const characterOptions: SelectOption[] = [
        { value: "", label: t("storyInspector.unassigned") },
        ...props.characters.map(character => ({
            value: character.profile.getId(),
            label: character.profile.getName(),
        })),
    ];
    const selectedCharacter = getCharacterById(props.characters, payload.characterId);

    /**
     * Picking the character changes who the row is about, and nothing else - the stage name is left
     * exactly as it was found, including left absent.
     *
     * It used to be auto-filled from the profile, and that is how a row comes to address a stage
     * object nothing put there. `objectName` is not a caption: it IS the key the portrait is
     * registered under, and a character row that carries no name keys on the character's id
     * instead. So a row given the cast name stopped answering to the same key as the row that
     * brought the character on stage, and the compiler was right to say it had nothing to act on -
     * the appearance change simply never happened, on a row whose stage-name field looked empty.
     */
    const updateCharacter = useCallback((characterIdValue: string | number) => {
        const characterId = String(characterIdValue) || undefined;
        onChange({ ...payload, characterId, pose: undefined, tags: undefined });
    }, [onChange, payload]);

    /**
     * The name later rows use to reach this character on stage, shown exactly when the stage is
     * actually keyed on it — `authoredCharacterStageName` is that one rule read backwards, so the
     * field cannot say "no stage name" about a value the compiler is keying on.
     *
     * The one thing that puts a value in there without anyone typing it is the bare block's literal
     * `"character"`, which the rule discards in favour of the character's id. It shows as the
     * placeholder rather than as a value, because it is not a name anyone chose.
     *
     * Display only. Whatever the payload already carries stays exactly as it is, and typing still
     * writes exactly what was typed — including clearing it, which is how a row that inherited a
     * stage name it should never have had gets back to keying on the character.
     */
    const derivedObjectName = selectedCharacter?.profile.getName() ?? "";
    const authoredObjectName = authoredCharacterStageName(payload);

    // The free numeric channel. Its own arm rather than a third `PuppetChannelControl` because it is
    // the one that is not a single name: a map of ids to numbers, each with the range the model gave.
    if (payload.operation === "setParams") {
        return (
            <div className="grid grid-cols-1 gap-3">
                <FieldGrid cols={2}>
                    <SelectField
                        label={t("storyInspector.field.character")}
                        options={characterOptions}
                        value={payload.characterId ?? ""}
                        onChange={updateCharacter}
                    />
                </FieldGrid>
                {selectedCharacter && isPuppetAppearanceKind(selectedCharacter.profile.appearance.getKind()) ? (
                    <Section title={t("storyInspector.character.puppetParams")}>
                        <PuppetParamRows
                            character={selectedCharacter}
                            params={payload.params ?? {}}
                            onChange={params => onChange({ ...payload, params })}
                        />
                    </Section>
                ) : selectedCharacter ? (
                    <div className="text-xs text-fg-subtle">{t("storyInspector.character.notPuppetHint")}</div>
                ) : (
                    <div className="text-xs text-fg-subtle">{t("storyInspector.character.chooseHint")}</div>
                )}
            </div>
        );
    }

    // A puppet state row addresses the inside of the box: no stage name, no transform, no transition.
    // What it does get is the model - the names it reported and a picture of it in the state this row
    // asks for. Blank is not "unfilled": it is the engine's `null`, the request to clear.
    if (payload.operation === "setMotion" || payload.operation === "setSkin") {
        const channel = payload.operation === "setMotion" ? "motion" : "skin";
        return (
            <div className="grid grid-cols-1 gap-3">
                <FieldGrid cols={2}>
                    <SelectField
                        label={t("storyInspector.field.character")}
                        options={characterOptions}
                        value={payload.characterId ?? ""}
                        onChange={updateCharacter}
                    />
                </FieldGrid>
                {selectedCharacter && isPuppetAppearanceKind(selectedCharacter.profile.appearance.getKind()) ? (
                    <Section title={t("storyInspector.section.appearance")}>
                        <PuppetChannelControl
                            character={selectedCharacter}
                            channel={channel}
                            value={payload.puppetName ?? ""}
                            onChange={puppetName => onChange({ ...payload, puppetName })}
                        />
                    </Section>
                ) : selectedCharacter ? (
                    // A character Studio draws itself has no runtime state to ask for. The command line
                    // refuses the line outright (`notPuppetCharacter`); a row that got here through the
                    // inspector says the same thing rather than offering a field the compile ignores.
                    <div className="text-xs text-fg-subtle">{t("storyInspector.character.notPuppetHint")}</div>
                ) : (
                    <div className="text-xs text-fg-subtle">{t("storyInspector.character.chooseHint")}</div>
                )}
            </div>
        );
    }

    // A rename touches the speaker label and nothing else - no portrait, so no stage name, appearance,
    // transform or transition. Offering those would be offering to edit fields the compile never reads.
    if (payload.operation === "setName") {
        return (
            <FieldGrid cols={2}>
                <SelectField
                    label={t("storyInspector.field.character")}
                    options={characterOptions}
                    value={payload.characterId ?? ""}
                    onChange={updateCharacter}
                />
                <TextField
                    label={t("storyInspector.character.displayName")}
                    value={payload.displayName ?? ""}
                    onChange={displayName => onChange({ ...payload, displayName })}
                />
            </FieldGrid>
        );
    }

    return (
        <div className="grid grid-cols-1 gap-3">
            <FieldGrid cols={2}>
                <SelectField
                    label={t("storyInspector.field.character")}
                    options={characterOptions}
                    value={payload.characterId ?? ""}
                    onChange={updateCharacter}
                />
                <TextField
                    label={t("storyInspector.character.objectName")}
                    value={authoredObjectName}
                    placeholder={derivedObjectName}
                    onChange={objectName => onChange({ ...payload, objectName })}
                />
            </FieldGrid>
            {selectedCharacter && isPuppetAppearanceKind(selectedCharacter.profile.appearance.getKind()) ? (
                // The three runtime-drawn kinds answer "which look" with a name only the model knows - so
                // the project-side picker has nothing to show, and the model is asked instead.
                <Section title={t("storyInspector.section.appearance")}>
                    <PuppetChannelControl
                        character={selectedCharacter}
                        channel="expression"
                        value={payload.puppetName ?? ""}
                        onChange={puppetName => onChange({ ...payload, puppetName })}
                    />
                </Section>
            ) : selectedCharacter ? (
                <Section title={t("storyInspector.section.appearance")}>
                    <CharacterAppearancePicker
                        character={selectedCharacter}
                        pose={payload.pose}
                        tags={payload.tags}
                        baseTags={payload.operation === "expression" && props.scene
                            ? characterRowAppearances(props.scene).get(props.blockId)?.before?.tags
                            : undefined}
                        onChange={next => onChange({ ...payload, pose: next.pose, tags: next.tags })}
                    />
                </Section>
            ) : (
                <div className="text-xs text-fg-subtle">{t("storyInspector.character.chooseHint")}</div>
            )}
            {/* A transition only applies where the image source is set (NLR `char(src, transition)`),
                i.e. changing a visible character's appearance. `exit` (`hide()`) and `move`
                (`transform()`) take a transform, not a transition; `enter`'s entrance is driven by
                its transform preset. So the transition editor is only meaningful for `expression`.
                It comes before the transform: a change of look is what the row is for, and its
                transition is the setting reached for with it - below the transform it sat under the
                panel's fold. */}
            {payload.operation === "expression" ? (
                <TransitionEditor
                    value={payload.transition}
                    context="expression"
                    onChange={transition => onChange({ ...payload, transition })}
                />
            ) : null}
            <TransformPresetEditor
                value={payload.transform}
                motionTargetKind="character"
                previewAssetId={transformPreviewAssetId(null, props.characters, payload)}
                inherited={payload.operation === "enter"
                    // Only an entrance inherits: every other operation addresses a character already
                    // on stage, whose props are whatever the rows before it left.
                    ? inheritedCharacterEntranceProps(selectedCharacter?.profile.getEntranceTransform(), payload.transform)
                    : undefined}
                inheritedLabel={t("storyInspector.transform.fromCharacter")}
                motionLabel={`${selectedCharacter?.profile.getName() ?? payload.objectName ?? t("storyInspector.motionTarget.character")} ${payload.operation}`}
                storyId={props.storyId}
                sceneId={props.sceneId}
                blockId={props.blockId}
                storyName={props.storyName}
                onChange={transform => onChange({ ...payload, transform })}
            />
            <Disclosure title={t("storyInspector.advanced")}>
                <div className="max-w-sm">
                    <AssetField
                        label={t("storyInspector.character.overrideImage")}
                        assetType={AssetType.Image}
                        assetId={payload.assetId}
                        onChange={assetId => onChange({ ...payload, assetId })}
                        allowAssetSets
                    />
                </div>
            </Disclosure>
        </div>
    );
}

function getCharacterById(characters: Character[], characterId: string | undefined): Character | null {
    if (!characterId) {
        return null;
    }
    return characters.find(character => character.profile.getId() === characterId) ?? null;
}

/**
 * The scalar channels of the bag, flattened to the `key=value` list this panel has always edited.
 *
 * The position's four axes are spelled out rather than nested, because that is how an author names
 * them (`xoffset=40`), and `brightness` stands in for the filter's dim - the one filter term a
 * transform row has ever set through this field.
 */
function transformParamsView(to: StoryTransformProps | undefined): Record<string, number> {
    const view: Record<string, number> = {};
    const assign = (key: string, value: number | undefined) => {
        if (value !== undefined) {
            view[key] = value;
        }
    };
    assign("zoom", to?.zoom);
    assign("scaleX", to?.scaleX);
    assign("scaleY", to?.scaleY);
    assign("rotation", to?.rotation);
    assign("opacity", to?.opacity);
    assign("xalign", to?.position?.xalign);
    assign("yalign", to?.position?.yalign);
    assign("xoffset", to?.position?.xoffset);
    assign("yoffset", to?.position?.yoffset);
    assign("brightness", to?.filter?.brightness);
    return view;
}

type DisplayableActionPayload = Extract<StoryActionPayload, { action: "displayable" }>;

/**
 * The dropdown's word for whatever the bag currently states.
 *
 * The presets are gone from storage, but not from the picker: they are still how an author names a
 * look, and the twenty names map onto the bag one way (v18's migration) and back the other way here.
 * A bag no name fits - two channels at once, which the old model could not even express - reads as
 * `custom`, which is honest: the row does something the list has no single word for.
 */
function transformPresetOf(
    ref: StoryTransformRef | undefined,
    projectPresets: readonly ProjectTransformPreset[] = [],
): string {
    // The project's own list is asked first, and by signature: a row carries a copy of the channels
    // and nothing saying where they came from, so recognising the bag is the only way to show the
    // author the name they saved rather than `custom`. A saved preset that happens to state exactly
    // what a shipped name states wins, which is the answer an author who named it expects.
    const saved = projectPresets.find(preset =>
        transformPresetSignature(preset.transform) === transformPresetSignature(ref));
    if (saved) {
        return `${PROJECT_PRESET_PREFIX}${saved.id}`;
    }
    if (ref?.clipReveal) {
        return ref.clipReveal.kind;
    }
    const to = ref?.to;
    if (!to) {
        return "none";
    }
    const stated = Object.entries(to).filter(([, value]) => value !== undefined).map(([key]) => key);
    if (stated.length === 0) {
        return "none";
    }
    if (stated.length === 1 && stated[0] === "position") {
        return placementWordFor(to.position) ?? "custom";
    }
    if (stated.length === 1 && stated[0] === "zoom") return "zoom";
    if (stated.length === 1 && stated[0] === "rotation") return "rotate";
    if (stated.length === 1 && stated[0] === "opacity") return to.opacity === 1 ? "fadeIn" : to.opacity === 0 ? "fadeOut" : "opacity";
    if (stated.length === 1 && stated[0] === "scaleX") return "flip";
    if (stated.length === 2 && stated.includes("scaleX") && stated.includes("scaleY")) return "scale";
    if (stated.length === 1 && stated[0] === "filter" && to.filter && Object.keys(to.filter).join() === "brightness") return "darken";
    return "custom";
}

/**
 * The inverse, through the same expansion table the v17 documents were migrated with - or, for one
 * of the project's own, through the bag it was saved with.
 *
 * A saved preset states the whole card, timing included, and replaces what the row held rather than
 * being merged into it: it was kept from a row that already worked, and half of it landing on top of
 * half of something else is not what the author saved.
 */
function withTransformPreset(
    ref: StoryTransformRef | undefined,
    preset: string,
    projectPresets: readonly ProjectTransformPreset[] = [],
): StoryTransformRef {
    if (preset.startsWith(PROJECT_PRESET_PREFIX)) {
        const saved = projectPresets.find(candidate => candidate.id === preset.slice(PROJECT_PRESET_PREFIX.length));
        // A preset that has since been deleted leaves the row exactly as it was. There is nothing to
        // seed from, and clearing the channels would be a change the author did not ask for.
        return saved ? { ...saved.transform, mode: "props" } : { ...ref, mode: "props" };
    }
    const { to, clipReveal } = expandLegacyTransformPreset(preset, transformParamsView(ref?.to));
    const next: StoryTransformRef = { ...ref, mode: "props", to };
    if (clipReveal) {
        next.clipReveal = clipReveal;
    } else {
        delete next.clipReveal;
    }
    return next;
}

/**
 * The image a transform row is acting on, when there is one.
 *
 * Used only to draw the channel previews, so being absent is fine - but being right is what makes
 * the picker say "this is what blur does to YOUR sprite" instead of "this is what blur does".
 *
 * The stage is read through {@link listSceneDisplayableTargets}, the same collector the target
 * picker and the command context use, scoped to the blocks BEFORE this row. So a `/transform hero`
 * written above the `/show` that puts `hero` on stage resolves to nothing, exactly as the target
 * field's "not on stage" badge already says - the preview and the badge cannot disagree.
 *
 * A character is the one stage object whose picture is not on its block: the block carries a
 * `characterId` and the appearance lives on the character, so that arm asks the entity. A puppet or
 * a layered character still answers null on purpose - their look is assembled at runtime from
 * several files and no single one of them is "the character", so picking one would be showing the
 * author a part of their art and calling it the whole.
 */
function transformPreviewAssetId(
    /** Where in the scene this row sits. `null` from the character editor, which needs no stage. */
    scope: { document: StoryDocument; sceneId: StorySceneId; blockId: StoryBlockId } | null,
    characters: Character[],
    payload: StoryActionPayload,
): string | undefined {
    const fromCharacter = (characterId: string | undefined): string | undefined => {
        const appearance = getCharacterById(characters, characterId)?.profile.appearance;
        if (!appearance || appearance.getKind() !== "preset") {
            return undefined;
        }
        return appearance.resolvePoseAssetId(undefined) ?? undefined;
    };

    if (payload.action === "image") {
        return payload.assetId;
    }
    if (payload.action === "character") {
        return fromCharacter(payload.characterId);
    }
    if (payload.action !== "displayable" || payload.target.builtin || !scope) {
        return undefined;
    }
    const onStage = listSceneDisplayableTargets(scope.document, scope.sceneId, scope.blockId)
        .find(option => matchesTarget(option, payload.target));
    if (!onStage) {
        return undefined;
    }
    if (onStage.assetId) {
        return onStage.assetId;
    }
    const source = scope.document.scenes[scope.sceneId]?.blocks[onStage.sourceBlockId];
    return source?.kind === "action" && source.payload.action === "character"
        ? fromCharacter(source.payload.characterId)
        : undefined;
}

function TransformPresetEditor(props: {
    value: StoryTransformRef | undefined;
    motionTargetKind: StoryDisplayableTargetKind;
    motionLabel: string;
    /** The picture the channel previews are drawn on - see `transformPreviewAssetId`. */
    previewAssetId?: string;
    /** Channels the stage applies that this row does not state - see `TransformChannelEditor`. */
    inherited?: StoryTransformProps;
    inheritedLabel?: string;
    storyId: string;
    sceneId: StorySceneId;
    blockId: string;
    storyName: string;
    onChange: (value: StoryTransformRef | undefined) => void;
}) {
    const { t } = useTranslation();
    const { presets: projectPresets } = useTransformPresets();
    const value: StoryTransformRef = props.value ?? { mode: "props" };
    const mode: "preset" | "animation" = value.mode === "animation" ? "animation" : "preset";
    const actionContext = {
        storyId: props.storyId,
        sceneId: props.sceneId,
        blockId: props.blockId,
        storyName: props.storyName,
    };
    return (
        <Section
            title={t("storyInspector.section.transform")}
            right={
                <SegToggle
                    value={mode}
                    options={[
                        { value: "preset", label: t("storyInspector.transform.presetMode") },
                        { value: "animation", label: t("storyInspector.transform.motionMode") },
                    ]}
                    onChange={next => props.onChange(next === "animation"
                        ? { ...value, mode: "animation" }
                        : { ...value, mode: undefined, animationId: undefined })}
                />
            }
        >
            {mode === "animation" ? (
                // Binding a motion writes this block's payload, but the picker behind the field also
                // mints motions - its `New` and every preset in its gallery call
                // `createAnimationAsset`, which writes a story animation of its own. That file is
                // not this story document, so a live session refuses it, and the picker has no
                // freeze guard of its own to say so.
                <BeyondStoryDocumentClamp>
                    <MotionField
                        value={props.value}
                        targetKind={props.motionTargetKind}
                        motionLabel={props.motionLabel}
                        actionContext={actionContext}
                        onChange={props.onChange}
                    />
                </BeyondStoryDocumentClamp>
            ) : (
                <div className="grid grid-cols-1 gap-2">
                    <FieldGrid cols={3}>
                        {/*
                          * The preset stays, and it seeds rather than owns: picking one writes the
                          * channels it always stood for, and the list below then edits them one by
                          * one. It used to be the only way in, which is why a bag it had no word for
                          * read `custom` and left the author with nothing to adjust.
                          */}
                        <SelectField
                            label={t("storyInspector.transform.preset")}
                            options={transformPresetOptions(t, transformPresetOf(value, projectPresets), projectPresets)}
                            value={transformPresetOf(value, projectPresets)}
                            onChange={preset => props.onChange(withTransformPreset(value, String(preset), projectPresets))}
                        />
                        <SecondsField
                            label={t("storyInspector.field.duration")}
                            value={value.durationMs}
                            onChange={durationMs => props.onChange({ ...value, durationMs })}
                        />
                        <EasingField
                            t={t}
                            value={value.easing}
                            onChange={easing => props.onChange({ ...value, easing })}
                        />
                    </FieldGrid>
                    <TransformChannelEditor
                        value={props.value}
                        targetKind={props.motionTargetKind}
                        previewAssetId={props.previewAssetId}
                        inherited={props.inherited}
                        inheritedLabel={props.inheritedLabel}
                        onChange={props.onChange}
                    />
                </div>
            )}
        </Section>
    );
}

function TransitionEditor(props: {
    value: StoryTransitionRef | undefined;
    context: TransitionEditorContext;
    onChange: (value: StoryTransitionRef | undefined) => void;
}) {
    // A stored ref whose `kind` is missing names no transition, and a row that names none is a cut -
    // see `storyTransitionKindOf`. The picker says None rather than sitting blank on a word it has
    // no option for, and the fields a kind governs stay hidden until one is chosen.
    const stored = props.value;
    const value: StoryTransitionRef = stored ? { ...stored, kind: storyTransitionKindOf(stored) } : { kind: "none" };
    const kind = value.kind;
    const realKind = kind === "none" ? "dissolve" : kind;
    const setBase = (patch: Partial<StoryTransitionRef>) => props.onChange({ ...value, kind: realKind, ...patch });
    const setParam = (patch: Record<string, StoryLiteralValue | undefined>) =>
        props.onChange({ ...value, kind: realKind, props: mergeParams(value.props, patch) });
    const { t } = useTranslation();
    return (
        <Section title={t("storyInspector.section.transition")}>
            <FieldGrid cols={4}>
                <SelectField
                    label={t("storyInspector.field.kind")}
                    options={transitionOptions(t, props.context)}
                    value={kind}
                    // A new kind starts from its own defaults: its parameters are its own (a blinds
                    // stagger means nothing to a clock wipe), and the old ones carried over invisibly,
                    // hidden behind fields the new kind does not show. Duration and easing stay.
                    onChange={next => {
                        if (next === "none") {
                            props.onChange(undefined);
                            return;
                        }
                        if (next === kind) {
                            return;
                        }
                        const { props: _previousParams, ruleAssetId, ...base } = value;
                        props.onChange({
                            ...base,
                            kind: next as StoryTransitionRef["kind"],
                            ...(next === "ruleReveal" && ruleAssetId ? { ruleAssetId } : {}),
                        });
                    }}
                />
                {kind === "none" ? null : (
                    <>
                        <SecondsField label={t("storyInspector.field.duration")} value={value.durationMs} onChange={durationMs => setBase({ durationMs })} />
                        <EasingField
                            t={t}
                            value={value.easing}
                            onChange={easing => setBase({ easing })}
                        />
                    </>
                )}
                {HOLDING_TRANSITION_KINDS.has(kind) ? (
                    // Seconds, out of the duration rather than on top of it: a 4s change holding for
                    // 2s is one second in, two of colour, one out. The number is what the player
                    // sees, which a percentage of the run could not promise - see the v22 note in
                    // `document.ts`.
                    <SecondsField
                        label={t("storyInspector.field.hold")}
                        value={value.holdMs}
                        onChange={holdMs => setBase({ holdMs })}
                    />
                ) : null}
                {kind === "fadeIn" ? (
                    <>
                        <NumberField label={t("storyInspector.transition.startX")} value={paramNumber(value.props, "x")} onChange={x => setParam({ x })} />
                        <NumberField label={t("storyInspector.transition.startY")} value={paramNumber(value.props, "y")} onChange={y => setParam({ y })} />
                    </>
                ) : null}
                {kind === "maskCircle" ? (
                    // 0.16.0: a hard iris (Mask.iris feather 0). The old partial from/to radii have no
                    // engine equivalent and are no longer offered - only the centre is adjustable.
                    <TextField label={t("storyInspector.field.center")} value={paramString(value.props, "center", "")} placeholder="50% 50%" onChange={center => setParam({ center: center || undefined })} />
                ) : null}
                {kind === "softWipe" ? (
                    <>
                        <SelectField
                            label={t("storyInspector.field.direction")}
                            options={wipeDirectionOptions(t)}
                            value={paramString(value.props, "direction", "left")}
                            onChange={direction => setParam({ direction: String(direction) })}
                        />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={12} />
                    </>
                ) : null}
                {kind === "blinds" ? (
                    <>
                        <SelectField
                            label={t("storyInspector.field.orientation")}
                            options={blindsOrientationOptions(t)}
                            value={paramString(value.props, "orientation", "horizontal")}
                            onChange={orientation => setParam({ orientation: String(orientation) })}
                        />
                        <NumberField label={t("storyInspector.field.slats")} value={paramNumber(value.props, "slats")} onChange={slats => setParam({ slats })} placeholder={8} />
                        {/* Hard slats by default, which is why this went unnoticed - but the compiler
                            has always read it, and every other feathered geometry offers it. */}
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={0} />
                        {/* How far apart the slats start, along the axis: 0 moves them together, 1
                            runs them strictly one after the next. The spread comes out of each
                            slat's own run, so the change still lands on the stated duration. */}
                        <NumberField label={t("storyInspector.field.slatDelay")} value={paramNumber(value.props, "stagger")} onChange={stagger => setParam({ stagger })} placeholder={0} />
                    </>
                ) : null}
                {kind === "slide" ? (
                    <SelectField
                        label={t("storyInspector.field.direction")}
                        options={wipeDirectionOptions(t)}
                        value={paramString(value.props, "direction", "left")}
                        onChange={direction => setParam({ direction: String(direction) })}
                    />
                ) : null}
                {kind === "softIris" ? (
                    <>
                        <TextField label={t("storyInspector.field.center")} value={paramString(value.props, "center", "")} placeholder="50% 50%" onChange={center => setParam({ center: center || undefined })} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={12} />
                        <SelectField
                            label={t("storyInspector.field.shape")}
                            options={irisShapeOptions(t)}
                            value={paramString(value.props, "shape", "circle")}
                            onChange={shape => setParam({ shape: String(shape) })}
                        />
                    </>
                ) : null}
                {kind === "barnDoor" ? (
                    <>
                        <SelectField
                            label={t("storyInspector.field.axis")}
                            options={blindsOrientationOptions(t)}
                            value={paramString(value.props, "axis", "horizontal")}
                            onChange={axis => setParam({ axis: String(axis) })}
                        />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={12} />
                    </>
                ) : null}
                {kind === "clock" ? (
                    <>
                        <TextField label={t("storyInspector.field.center")} value={paramString(value.props, "center", "")} placeholder="50% 50%" onChange={center => setParam({ center: center || undefined })} />
                        <NumberField label={t("storyInspector.field.fromAngle")} value={paramNumber(value.props, "from")} onChange={from => setParam({ from })} placeholder={0} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={24} />
                        <SelectField
                            label={t("storyInspector.field.direction")}
                            options={clockDirectionOptions(t)}
                            value={paramString(value.props, "direction", "clockwise")}
                            onChange={direction => setParam({ direction: String(direction) })}
                        />
                    </>
                ) : null}
                {kind === "fan" ? (
                    <>
                        <NumberField label={t("storyInspector.field.blades")} value={paramNumber(value.props, "blades")} onChange={blades => setParam({ blades })} placeholder={4} />
                        <TextField label={t("storyInspector.field.center")} value={paramString(value.props, "center", "")} placeholder="50% 50%" onChange={center => setParam({ center: center || undefined })} />
                        <NumberField label={t("storyInspector.field.fromAngle")} value={paramNumber(value.props, "from")} onChange={from => setParam({ from })} placeholder={0} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={10} />
                    </>
                ) : null}
                {kind === "dots" ? (
                    <>
                        <NumberField label={t("storyInspector.field.rows")} value={paramNumber(value.props, "rows")} onChange={rows => setParam({ rows })} placeholder={6} />
                        <NumberField label={t("storyInspector.field.cols")} value={paramNumber(value.props, "cols")} onChange={cols => setParam({ cols })} placeholder={10} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={20} />
                        <NumberField label={t("storyInspector.field.stagger")} value={paramNumber(value.props, "stagger")} onChange={stagger => setParam({ stagger })} placeholder={0} />
                    </>
                ) : null}
                {kind === "blurDissolve" ? (
                    <NumberField label={t("storyInspector.transition.blurPx")} value={paramNumber(value.props, "blur")} onChange={blur => setParam({ blur })} placeholder={16} />
                ) : null}
                {kind === "ruleReveal" ? (
                    <>
                        {/* The picture is not a `props` entry — it is an asset id, and it is set
                            through the ref itself so the reference index can find it. */}
                        <AssetField
                            label={t("storyInspector.field.rule")}
                            assetType={AssetType.Image}
                            assetId={value.ruleAssetId}
                            onChange={ruleAssetId => props.onChange({ ...value, kind: realKind, ruleAssetId })}
                        />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={12} />
                        <ToggleField
                            label={t("storyInspector.field.inverted")}
                            checked={value.props?.inverted === true}
                            onChange={inverted => setParam({ inverted })}
                        />
                    </>
                ) : null}
                {kind === "throughColor" ? (
                    <>
                        <SelectField
                            label={t("storyInspector.field.pattern")}
                            options={throughColorPatternOptions(t)}
                            value={throughColorPatternOf(value)}
                            onChange={pattern => setParam({ pattern: String(pattern) })}
                        />
                        <ColorTextField label={t("storyInspector.field.color")} value={paramString(value.props, "color", "")} fallback="#000000" onChange={color => setParam({ color: color || undefined })} />
                    </>
                ) : null}
                {kind === "throughColor" && throughColorPatternOf(value) === "linear" ? (
                    <>
                        <SelectField
                            label={t("storyInspector.field.direction")}
                            options={wipeDirectionOptions(t)}
                            value={paramString(value.props, "direction", "left")}
                            onChange={direction => setParam({ direction: String(direction) })}
                        />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={12} />
                    </>
                ) : null}
                {kind === "throughColor" && throughColorPatternOf(value) === "blinds" ? (
                    <>
                        <SelectField
                            label={t("storyInspector.field.orientation")}
                            options={blindsOrientationOptions(t)}
                            value={paramString(value.props, "orientation", "horizontal")}
                            onChange={orientation => setParam({ orientation: String(orientation) })}
                        />
                        <NumberField label={t("storyInspector.field.slats")} value={paramNumber(value.props, "slats")} onChange={slats => setParam({ slats })} placeholder={8} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={0} />
                        <NumberField label={t("storyInspector.field.slatDelay")} value={paramNumber(value.props, "stagger")} onChange={stagger => setParam({ stagger })} placeholder={0} />
                    </>
                ) : null}
                {kind === "throughColor" && throughColorPatternOf(value) === "iris" ? (
                    <>
                        <TextField label={t("storyInspector.field.center")} value={paramString(value.props, "center", "")} placeholder="50% 50%" onChange={center => setParam({ center: center || undefined })} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={12} />
                        <SelectField
                            label={t("storyInspector.field.shape")}
                            options={irisShapeOptions(t)}
                            value={paramString(value.props, "shape", "circle")}
                            onChange={shape => setParam({ shape: String(shape) })}
                        />
                    </>
                ) : null}
                {kind === "throughColor" && throughColorPatternOf(value) === "barnDoor" ? (
                    <>
                        <SelectField
                            label={t("storyInspector.field.axis")}
                            options={blindsOrientationOptions(t)}
                            value={paramString(value.props, "axis", "horizontal")}
                            onChange={axis => setParam({ axis: String(axis) })}
                        />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={12} />
                    </>
                ) : null}
                {kind === "throughColor" && throughColorPatternOf(value) === "clock" ? (
                    <>
                        <TextField label={t("storyInspector.field.center")} value={paramString(value.props, "center", "")} placeholder="50% 50%" onChange={center => setParam({ center: center || undefined })} />
                        <NumberField label={t("storyInspector.field.fromAngle")} value={paramNumber(value.props, "from")} onChange={from => setParam({ from })} placeholder={0} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={24} />
                        <SelectField
                            label={t("storyInspector.field.direction")}
                            options={clockDirectionOptions(t)}
                            value={paramString(value.props, "direction", "clockwise")}
                            onChange={direction => setParam({ direction: String(direction) })}
                        />
                    </>
                ) : null}
                {kind === "throughColor" && throughColorPatternOf(value) === "fan" ? (
                    <>
                        <NumberField label={t("storyInspector.field.blades")} value={paramNumber(value.props, "blades")} onChange={blades => setParam({ blades })} placeholder={4} />
                        <TextField label={t("storyInspector.field.center")} value={paramString(value.props, "center", "")} placeholder="50% 50%" onChange={center => setParam({ center: center || undefined })} />
                        <NumberField label={t("storyInspector.field.fromAngle")} value={paramNumber(value.props, "from")} onChange={from => setParam({ from })} placeholder={0} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={10} />
                    </>
                ) : null}
                {kind === "throughColor" && throughColorPatternOf(value) === "dots" ? (
                    <>
                        <NumberField label={t("storyInspector.field.rows")} value={paramNumber(value.props, "rows")} onChange={rows => setParam({ rows })} placeholder={6} />
                        <NumberField label={t("storyInspector.field.cols")} value={paramNumber(value.props, "cols")} onChange={cols => setParam({ cols })} placeholder={10} />
                        <NumberField label={t("storyInspector.field.feather")} value={paramNumber(value.props, "feather")} onChange={feather => setParam({ feather })} placeholder={20} />
                        <NumberField label={t("storyInspector.field.stagger")} value={paramNumber(value.props, "stagger")} onChange={stagger => setParam({ stagger })} placeholder={0} />
                    </>
                ) : null}
                {kind === "throughColor" && throughColorPatternOf(value) !== "plain" ? (
                    <>
                        {/* Which way the geometry runs while it covers. The iris defaults the other
                            way round - closing rim-in is the classic iris-to-black, and is what every
                            iris written before this toggle existed was playing. */}
                        <ToggleField
                            label={t("storyInspector.field.reverse")}
                            checked={value.props?.inverted === undefined
                                ? throughColorPatternOf(value) === "iris"
                                : value.props.inverted === true}
                            onChange={inverted => setParam({ inverted })}
                        />
                        <SelectField
                            label={t("storyInspector.field.uncover")}
                            options={throughColorUncoverOptions(t)}
                            value={paramString(value.props, "uncover", "retreat")}
                            onChange={uncover => setParam({ uncover: String(uncover) })}
                        />
                    </>
                ) : null}
                {kind === "darkness" ? (
                    // Left empty, the compiler applies the 1 → 0 pair: the new frame emerges out of
                    // black. Values outside 0-1 are clamped by the compiler, not by this field.
                    <>
                        <NumberField label={t("storyInspector.transition.darknessFrom")} value={paramNumber(value.props, "from")} onChange={from => setParam({ from })} placeholder={1} />
                        <NumberField label={t("storyInspector.transition.darknessTo")} value={paramNumber(value.props, "to")} onChange={to => setParam({ to })} placeholder={0} />
                    </>
                ) : null}
                {kind === "exposure" ? (
                    // Left empty the compiler applies 4.6 EV / 0.04 lift / no hold. Lift is the
                    // one to reach for on a night scene: gain alone leaves the shadows black.
                    <>
                        <NumberField label={t("storyInspector.transition.exposureEv")} value={paramNumber(value.props, "ev")} onChange={ev => setParam({ ev })} placeholder={4.6} />
                        <NumberField label={t("storyInspector.transition.exposureLift")} value={paramNumber(value.props, "lift")} onChange={lift => setParam({ lift })} placeholder={0.04} />
                    </>
                ) : null}
            </FieldGrid>
            {kind === "none" ? null : (
                <div className="mt-1.5 text-2xs text-fg-subtle">{transitionHints(t)[realKind] ?? ""}</div>
            )}
        </Section>
    );
}

/**
 * The three transitions with an extreme to sit at, and so the three that read
 * {@link StoryTransitionRef.holdMs}: the colour, the blown-out frame, the starting darkness.
 */
const HOLDING_TRANSITION_KINDS = new Set<string>(["throughColor", "exposure", "darkness"]);

/** The geometry a through-colour row covers through - `plain` being no geometry at all. */
function throughColorPatternOf(value: StoryTransitionRef): string {
    return paramString(value.props, "pattern", "plain");
}

/**
 * `fallback` is what an unset field resolves to: the swatch paints it and the text box shows it as a
 * placeholder, rather than as typed text - an unset colour written into the box read as one the
 * author had chosen, and typing appended to it.
 */
function ColorTextField(props: { label: string; value: string; onChange: (value: string) => void; fallback?: string }) {
    const parsedColorValue = parseColorValue(props.value || props.fallback || "#ffffff", {
        hex: "#ffffff",
        alpha: 1,
    });
    const colorValue: ColorValue = { hex: parsedColorValue.hex, alpha: 1 };
    return (
        <div>
            <label className={FIELD_LABEL_CLASS}>{props.label}</label>
            <div className="flex items-center gap-2">
                <ColorPickerTrigger
                    value={colorValue}
                    displayMode="icon"
                    allowOpacity={false}
                    onChange={next => props.onChange(colorValueToCss({ hex: next.hex, alpha: 1 }))}
                />
                <EnhancedInput className="min-w-0 flex-1" value={props.value} placeholder={props.fallback} onChange={props.onChange} />
            </div>
        </div>
    );
}

function BackgroundActionEditor(props: {
    payload: Extract<StoryActionPayload, { action: "setBackground" }>;
    onChange: (payload: Extract<StoryActionPayload, { action: "setBackground" }>) => void;
}) {
    const { t } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    const assetsService = useMemo(
        () => context && isInitialized ? context.services.get<AssetsService>(Services.Assets) : null,
        [context, isInitialized],
    );
    const selectedAsset = props.payload.assetId
        ? assetsService?.getAssets()[AssetType.Image]?.[props.payload.assetId] ?? null
        : null;
    // A background is the field a set is most often wanted for - the same room in two languages, or
    // an edition that ships different art - so the picker offers them here and the row stores the
    // set's id. Assembly resolves it from the block's own `assetId`, which is where this writes.
    const { virtualGroups, resolveAssetPreviewUrl, findSet } = useAssetSetPickerSource({
        context,
        isInitialized,
        assetType: AssetType.Image,
        enabled: true,
    });
    const selectedSet = props.payload.assetId && !selectedAsset ? findSet(props.payload.assetId) : null;
    // What the set's fallback resolves to, because that is what the scene shows unless a variant
    // says otherwise - and a picture is what tells an author they picked the right set.
    const imageAssetId = selectedSet
        ? selectedSet.contents.cells.find(cell => cell.value === selectedSet.set.axis.fallback)?.assetId ?? null
        : props.payload.assetId ?? null;
    const { url, loading, error } = useAssetObjectUrl(imageAssetId);
    const assetNotice = useAssetFieldNotice(imageAssetId, Boolean(props.payload.assetId && error));
    const [mode, setMode] = useState<"image" | "color">(() => props.payload.assetId ? "image" : "color");
    const [selectorOpen, setSelectorOpen] = useState(false);
    const imageButtonRef = useRef<HTMLButtonElement | null>(null);
    const latestPayloadRef = useRef(props.payload);
    const latestOnChangeRef = useRef(props.onChange);

    useEffect(() => {
        latestPayloadRef.current = props.payload;
        latestOnChangeRef.current = props.onChange;
    }, [props.payload, props.onChange]);

    const selectImageMode = useCallback(() => {
        setMode("image");
    }, []);

    const selectColorMode = useCallback(() => {
        setMode("color");
    }, []);

    const handleSelectImage = useCallback(
        (assets: Asset[]) => {
            const selected = assets[0];
            if (!selected) {
                return;
            }
            latestOnChangeRef.current({
                ...latestPayloadRef.current,
                assetId: selected.id,
                color: undefined,
            });
            setMode("image");
            setSelectorOpen(false);
        },
        [],
    );

    const clearImage = useCallback(() => {
        latestOnChangeRef.current({
            ...latestPayloadRef.current,
            assetId: undefined,
        });
    }, []);

    const handleColorChange = useCallback(
        (colorValue: ColorValue) => {
            latestOnChangeRef.current({
                ...latestPayloadRef.current,
                assetId: undefined,
                color: colorValueToCss({ hex: colorValue.hex, alpha: 1 }),
            });
        },
        [],
    );

    const parsedColorValue = parseColorValue(props.payload.color, {
        hex: "#000000",
        alpha: 1,
    });
    const colorValue: ColorValue = { hex: parsedColorValue.hex, alpha: 1 };
    const imageLabel = selectedAsset?.name
        ?? selectedSet?.set.name
        ?? (props.payload.assetId ? t("storyInspector.background.missing") : t("storyInspector.background.none"));

    return (
        <div className="grid grid-cols-1 gap-3">
            <div className="inline-flex w-fit overflow-hidden rounded-md border border-edge bg-surface">
                <button
                    type="button"
                    className={[
                        "flex h-8 items-center gap-1.5 px-3 text-xs transition-colors",
                        mode === "image" ? "bg-primary/20 text-primary" : "text-fg-muted hover:bg-fill-subtle hover:text-fg",
                    ].join(" ")}
                    onClick={selectImageMode}
                >
                    <ImageIcon className="h-3.5 w-3.5" />
                    {t("storyInspector.background.image")}
                </button>
                <button
                    type="button"
                    className={[
                        "flex h-8 items-center gap-1.5 border-l border-edge px-3 text-xs transition-colors",
                        mode === "color" ? "bg-primary/20 text-primary" : "text-fg-muted hover:bg-fill-subtle hover:text-fg",
                    ].join(" ")}
                    onClick={selectColorMode}
                >
                    <Palette className="h-3.5 w-3.5" />
                    {t("storyInspector.background.color")}
                </button>
            </div>

            {mode === "image" ? (
                <div className="nl-field-grid nl-field-grid-2">
                    <button
                        ref={imageButtonRef}
                        type="button"
                        className="group relative aspect-[16/9] min-h-32 overflow-hidden rounded-md border border-edge bg-surface text-left focus-visible:outline-none"
                        onClick={() => setSelectorOpen(true)}
                    >
                        {url ? (
                            <img
                                src={url}
                                alt=""
                                className="absolute inset-0 h-full w-full object-cover"
                                draggable={false}
                            />
                        ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-fg-subtle">
                                <ImageIcon className="h-5 w-5 text-fg-subtle" />
                                <span>{imageLabel}</span>
                            </div>
                        )}
                        {loading ? (
                            <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-xs text-white">
                                {t("common.loading")}
                            </div>
                        ) : null}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-2xs tracking-[0.22em] text-white opacity-0 transition-opacity group-hover:opacity-100">
                            {t("storyInspector.background.change")}
                        </div>
                    </button>
                    <div className="flex min-w-0 flex-col gap-2">
                        <div>
                            <div className={FIELD_LABEL_CLASS}>{t("storyInspector.background.image")}</div>
                            <div className="flex h-9 min-h-[34px] min-w-0 items-center rounded-md border border-edge bg-surface-raised px-3 text-sm text-fg-muted">
                                <span className={["truncate", selectedAsset ? "" : "text-fg-subtle"].join(" ")}>
                                    {imageLabel}
                                </span>
                            </div>
                        </div>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                className="h-8 rounded-md border border-edge bg-fill-subtle px-3 text-xs text-fg hover:border-primary/40 hover:text-primary"
                                onClick={() => setSelectorOpen(true)}
                            >
                                {selectedAsset || selectedSet
                                    ? t("storyInspector.background.change")
                                    : t("storyInspector.background.select")}
                            </button>
                            <button
                                type="button"
                                className="grid h-8 w-8 place-items-center rounded-md border border-edge bg-fill-subtle text-fg-muted hover:border-danger/40 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40"
                                onClick={clearImage}
                                disabled={!props.payload.assetId}
                                data-tip={t("storyInspector.background.clearImage")} aria-label={t("storyInspector.background.clearImage")}
                            >
                                <Trash2 className="h-3.5 w-3.5" />
                            </button>
                        </div>
                        {assetNotice ? (
                            <div className="text-2xs leading-snug text-warning/90">
                                {assetNotice}
                            </div>
                        ) : null}
                    </div>
                </div>
            ) : (
                <div className="max-w-md">
                    <label className={FIELD_LABEL_CLASS}>{t("storyInspector.background.color")}</label>
                    <div>
                        <ColorPickerTrigger
                            value={colorValue}
                            displayMode="icon"
                            allowOpacity={false}
                            onChange={handleColorChange}
                        />
                    </div>
                </div>
            )}

            <TransitionEditor
                value={props.payload.transition}
                context="scene"
                onChange={transition => props.onChange({ ...props.payload, transition })}
            />

            <AssetSelector
                visible={selectorOpen}
                assetType={AssetType.Image}
                onClose={() => setSelectorOpen(false)}
                onConfirm={handleSelectImage}
                selectedIds={props.payload.assetId ? [props.payload.assetId] : []}
                anchorRef={imageButtonRef}
                title={t("storyInspector.background.selectImageTitle")}
                multiple={false}
                {...(virtualGroups ? { virtualGroups, resolveAssetPreviewUrl } : {})}
            />
        </div>
    );
}

function ControlPayloadFields(props: { document: StoryDocument; sceneId: StorySceneId; payload: StoryControlPayload; onChange: (payload: StoryBlock["payload"]) => void }) {
    const { t } = useTranslation();
    if (props.payload.control === "condition") {
        return <div className="text-sm text-fg-muted">{t("storyInspector.control.conditionContainer")}</div>;
    }
    if (props.payload.control === "label") {
        const labelPayload = props.payload;
        return (
            <div className="max-w-sm">
                <TextField
                    label={t("storyInspector.control.labelName")}
                    value={labelPayload.name}
                    onChange={name => props.onChange({ ...labelPayload, name })}
                />
            </div>
        );
    }
    if (props.payload.control === "goto") {
        const gotoPayload = props.payload;
        // A picker, not a free field: the target must be a label declared in THIS scene or the build
        // fails, so offering the scene's own labels is the difference between a choice and a guess.
        // Any dangling value already stored stays selectable, or switching rows would silently rewrite it.
        const names = sceneLabelNames(props.document.scenes[props.sceneId]);
        const options: SelectOption[] = names.map(name => ({ value: name, label: name }));
        if (gotoPayload.targetLabel && !names.includes(gotoPayload.targetLabel)) {
            options.unshift({ value: gotoPayload.targetLabel, label: gotoPayload.targetLabel });
        }
        return (
            <div className="max-w-sm">
                <SelectField
                    label={t("storyInspector.control.gotoTarget")}
                    options={options.length > 0 ? options : [{ value: "", label: t("storyInspector.control.noLabels"), disabled: true }]}
                    value={gotoPayload.targetLabel}
                    onChange={targetLabel => props.onChange({ ...gotoPayload, targetLabel: String(targetLabel) })}
                />
            </div>
        );
    }
    if (props.payload.control === "break") {
        return <div className="text-sm text-fg-muted">{t("storyInspector.control.breakHint")}</div>;
    }
    if (props.payload.control === "cut") {
        return <CutPointFields payload={props.payload} onChange={props.onChange} />;
    }
    if (props.payload.control === "ending") {
        return <EndingFields payload={props.payload} onChange={props.onChange} />;
    }
    if (props.payload.control === "quit") {
        return <QuitFields payload={props.payload} onChange={props.onChange} />;
    }
    if (props.payload.control !== "conditionBranch") {
        const groupPayload = props.payload as Extract<StoryControlPayload, { control: "sequence" | "parallel" | "race" | "repeat" }>;
        const isRepeat = groupPayload.control === "repeat";
        const conditional = isRepeat && groupPayload.until !== undefined;
        // What the group does, read the way the compiler reads it: a row's `mode` decides how it
        // runs, so the fields show the kind of group and the wait that `mode` makes - never a
        // `control` word the game does not follow. Every write below states both fields together.
        const run = isRepeat ? null : resolveStoryGroupRunMode(groupPayload);
        const kind = run ? storyGroupKindOfMode(run) : "repeat";
        const waits = run ? storyGroupWaits(run) : true;
        return (
            <div className="grid grid-cols-1 gap-3">
                <div className="nl-field-grid">
                    <SelectField
                        label={t("storyInspector.control.control")}
                        options={[
                            { value: "sequence", label: t("storyInspector.control.sequence") },
                            { value: "parallel", label: t("storyInspector.control.parallel") },
                            { value: "race", label: t("storyInspector.control.race") },
                            { value: "repeat", label: t("storyInspector.control.repeat") },
                        ]}
                        value={kind}
                        onChange={control => {
                            const next = control as StoryGroupKind | "repeat";
                            // `until` belongs to `repeat` alone - a sequence that kept one would be a
                            // field no path reads and every future reader has to explain away. `mode`
                            // is the same for `repeat`, whose body never reads it.
                            props.onChange(next === "repeat"
                                ? { ...groupPayload, control: next, mode: undefined }
                                : { ...groupPayload, control: next, mode: storyGroupRunModeFor(next, waits), until: undefined });
                        }}
                    />
                    {kind === "sequence" || kind === "parallel" ? (
                        <SelectField
                            label={t("storyInspector.control.rowsAfter")}
                            options={[
                                { value: "wait", label: t("storyInspector.control.rowsAfterWait") },
                                { value: "start", label: t("storyInspector.control.rowsAfterStart") },
                            ]}
                            value={waits ? "wait" : "start"}
                            onChange={value => props.onChange({
                                ...groupPayload,
                                control: kind,
                                mode: storyGroupRunModeFor(kind, value === "wait"),
                            })}
                        />
                    ) : null}
                    {isRepeat ? (
                        <SelectField
                            label={t("storyInspector.control.loopKind")}
                            options={[
                                { value: "times", label: t("storyInspector.control.loopKindTimes") },
                                { value: "until", label: t("storyInspector.control.loopKindUntil") },
                            ]}
                            value={conditional ? "until" : "times"}
                            // The switch is a swap, not an overlay: the form it leaves keeps no field
                            // behind, because a stored `times` under an `until` loop is a number the
                            // header would offer to edit and the compiler would never read.
                            onChange={kind => props.onChange(kind === "until"
                                ? { ...groupPayload, times: undefined, until: groupPayload.until ?? EMPTY_EXPRESSION_CONDITION }
                                : { ...groupPayload, until: undefined, times: groupPayload.times ?? 2 })}
                        />
                    ) : null}
                    {isRepeat && !conditional ? (
                        <NumberField label={t("storyInspector.control.times")} value={groupPayload.times} onChange={times => props.onChange({ ...groupPayload, times })} />
                    ) : null}
                </div>
                {conditional ? (
                    <div className="flex flex-col gap-2">
                        <div className={FIELD_LABEL_CLASS}>{t("storyInspector.control.until")}</div>
                        <ConditionEditor
                            document={props.document}
                            sceneId={props.sceneId}
                            value={groupPayload.until}
                            onChange={until => props.onChange({ ...groupPayload, until: until ?? EMPTY_EXPRESSION_CONDITION })}
                        />
                        <div className="text-2xs text-fg-subtle">{t("storyInspector.control.untilHint")}</div>
                    </div>
                ) : null}
            </div>
        );
    }
    const branchPayload = props.payload;
    return (
        <div className="grid grid-cols-1 gap-3">
            <SelectField
                label={t("storyInspector.control.branch")}
                options={branchOptions(t)}
                value={branchPayload.branch}
                onChange={branch => props.onChange({ ...branchPayload, branch: branch as "if" | "elseIf" | "else" })}
            />
            {branchPayload.branch !== "else" ? (
                <div className="flex flex-col gap-2">
                    <ConditionEditor
                        document={props.document}
                        sceneId={props.sceneId}
                        value={branchPayload.condition}
                        onChange={condition => props.onChange({ ...branchPayload, condition })}
                    />
                    {/* An expression condition used to warrant a "not supported" banner. It now compiles
                        and previews like any other, so the only thing worth surfacing is the opposite
                        case: an expression that stopped resolving (its variable was renamed or deleted). */}
                    {branchPayload.condition?.kind === "expression" && !isStoryExpressionEvaluable(branchPayload.condition.expression.ast) ? (
                        <div className="rounded-md border border-warning/20 bg-warning/10 px-2 py-1.5 text-xs text-warning">
                            {t("storyInspector.condition.brokenExpression")}
                        </div>
                    ) : null}
                    {branchPayload.condition ? (
                        <button
                            type="button"
                            className="h-8 w-fit rounded-md border border-edge px-2 text-xs text-fg-muted hover:border-danger/40 hover:text-danger"
                            onClick={() => props.onChange({ ...branchPayload, condition: undefined })}
                        >
                            {t("storyInspector.condition.clear")}
                        </button>
                    ) : null}
                </div>
            ) : (
                <div className="text-sm text-fg-muted">{t("storyInspector.control.elseHint")}</div>
            )}
        </div>
    );
}

/**
 * A cut point's one field: which build variant ends here.
 *
 * A picker over the variants the author created, the way `/goto`'s target is a picker over this
 * scene's labels. The release variant is not offered - a row naming it ends nothing - and a stored id
 * that names no variant stays selectable, or opening the card would silently rewrite the row of a
 * variant that was deleted.
 */
function CutPointFields(props: {
    payload: Extract<StoryControlPayload, { control: "cut" }>;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const tags = useProjectAppTags();
    const authored = tags.filter(tag => !isBuiltinAppTagId(tag.id));
    const options: SelectOption[] = authored.map(tag => ({ value: tag.id, label: tag.name }));
    if (props.payload.appTagId && !authored.some(tag => tag.id === props.payload.appTagId)) {
        options.unshift({
            value: props.payload.appTagId,
            // A deleted variant resolves to release, and a cut point naming release ends nothing, so
            // that is what the row now does. The option says it rather than showing a dangling id.
            label: t("storyInspector.control.cutMissingVariant", { name: RELEASE_APP_TAG.name }),
        });
    }
    return (
        <div className="flex max-w-sm flex-col gap-2">
            <SelectField
                label={t("storyInspector.control.cutVariant")}
                options={options.length > 0 ? options : [{ value: "", label: t("storyInspector.control.cutNoVariants"), disabled: true }]}
                value={props.payload.appTagId}
                onChange={appTagId => props.onChange({ ...props.payload, appTagId: String(appTagId) })}
            />
            <div className="text-2xs text-fg-subtle">{t("storyInspector.control.cutHint")}</div>
        </div>
    );
}

/**
 * The two values an ending row carries: its name, and the page the player lands on.
 *
 * The page is three-valued and the select says so in words, because the two non-inheriting answers
 * are real decisions an author makes for one ending and not for the others - a bad end that simply
 * stops on its last frame is a choice, not an unset field. The stored shape is a discriminated union
 * for exactly that reason (see `StoryEndingPage`), so nothing downstream has to guess which falsy
 * value meant which.
 *
 * A page this project no longer has stays selectable rather than being silently dropped: switching
 * rows must not rewrite a value, and an author renaming pages needs to see which ending still points
 * at the one they deleted.
 */
function EndingFields(props: {
    payload: Extract<StoryControlPayload, { control: "ending" }>;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const surfaces = useProjectSurfaces();
    const page = props.payload.page;
    const selected = !page
        ? ENDING_PAGE_INHERIT
        : page.kind === "none"
            ? ENDING_PAGE_NONE
            : `${ENDING_PAGE_SURFACE_PREFIX}${page.surfaceId}`;

    const options = useMemo<SelectOption[]>(() => {
        const known = surfaces.map(surface => ({
            value: `${ENDING_PAGE_SURFACE_PREFIX}${surface.id}`,
            label: surface.name,
        }));
        const missing = page?.kind === "surface" && !surfaces.some(surface => surface.id === page.surfaceId)
            ? [{ value: selected, label: page.surfaceId }]
            : [];
        return [
            { value: ENDING_PAGE_INHERIT, label: t("storyInspector.control.endingPageInherit") },
            { value: ENDING_PAGE_NONE, label: t("storyInspector.control.endingPageNone") },
            ...known,
            ...missing,
        ];
    }, [page, selected, surfaces, t]);

    return (
        <div className="flex max-w-sm flex-col gap-2">
            <TextField
                label={t("storyInspector.control.endingName")}
                value={props.payload.name}
                onChange={name => props.onChange({ ...props.payload, name })}
            />
            <SelectField
                label={t("storyInspector.control.endingPage")}
                options={options}
                value={selected}
                onChange={next => props.onChange({ ...props.payload, page: parseEndingPageOption(String(next)) })}
            />
        </div>
    );
}

/**
 * The one value a `/quit` row carries: the page the run hands the screen to.
 *
 * A plain page picker rather than the ending row's three-valued one, because neither of that one's
 * other two answers exists here: there is no project-level "quit page" to inherit, and quitting to
 * nothing would strand the player on a last frame with no story behind it. So the field is required,
 * and blank is an unfinished row rather than a decision - the same reading `story/quit-page-missing`
 * takes.
 *
 * A page this project no longer has stays selectable, for the reason `EndingFields` gives: opening
 * the row must not rewrite its value, and an author needs to see which row still points at the page
 * they deleted.
 */
function QuitFields(props: {
    payload: Extract<StoryControlPayload, { control: "quit" }>;
    onChange: (payload: StoryBlock["payload"]) => void;
}) {
    const { t } = useTranslation();
    const surfaces = useProjectSurfaces();
    const selected = props.payload.surfaceId;

    const options = useMemo<SelectOption[]>(() => {
        const known = surfaces.map(surface => ({ value: surface.id, label: surface.name }));
        const missing = selected && !surfaces.some(surface => surface.id === selected)
            ? [{ value: selected, label: selected }]
            : [];
        return [
            { value: "", label: t("storyInspector.control.quitPageUnset") },
            ...known,
            ...missing,
        ];
    }, [selected, surfaces, t]);

    return (
        <div className="flex max-w-sm flex-col gap-2">
            <SelectField
                label={t("storyInspector.control.quitPage")}
                options={options}
                value={selected}
                onChange={next => props.onChange({ ...props.payload, surfaceId: String(next) })}
            />
            <div className="text-2xs text-fg-subtle">{t("storyInspector.control.quitHint")}</div>
        </div>
    );
}

/** The select's own vocabulary. Prefixed so a page id can never collide with either sentinel. */
const ENDING_PAGE_INHERIT = "inherit";
const ENDING_PAGE_NONE = "none";
const ENDING_PAGE_SURFACE_PREFIX = "surface:";

function parseEndingPageOption(value: string): StoryEndingPage | undefined {
    if (value === ENDING_PAGE_NONE) {
        return { kind: "none" };
    }
    if (value.startsWith(ENDING_PAGE_SURFACE_PREFIX)) {
        return { kind: "surface", surfaceId: value.slice(ENDING_PAGE_SURFACE_PREFIX.length) };
    }
    // Undefined, not a `{kind:"inherit"}` arm: absence is what "the build decides" is stored as, and
    // a third arm would be a second spelling of it.
    return undefined;
}

function TextSegmentEditor(props: {
    label: string;
    text: StoryTextSegment | undefined;
    role: StoryTextSegment["role"];
    generateTextId: () => string;
    onChange: (text: StoryTextSegment) => void;
}) {
    const text = props.text ?? { textId: props.generateTextId(), role: props.role, value: "" };
    return (
        <div className="grid grid-cols-1 gap-2">
            <LabeledTextarea
                label={props.label}
                className="min-h-20"
                value={text.value}
                // Through the formatted runs, not around them: on a styled line `rich` is what the
                // game reads, so writing `value` alone changed nothing that showed.
                onChange={value => props.onChange(rewriteSegmentText(text, value))}
            />
            <TextIdReadout text={text} />
        </div>
    );
}

/**
 * The line's localization key: the id translation and voice-over file this line under. It is a uuid,
 * which is nothing an author reads — so it stays folded away and copies in one click, the same shape
 * the asset overview's storage row uses for hashes and shard paths (U3a).
 */
function TextIdReadout(props: { text: StoryTextSegment }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    // A uuid is nothing an author reads, so the row exists only with developer options on, where every
    // other id in Studio is offered as well.
    const developerMode = useDeveloperMode();
    if (!developerMode) {
        return null;
    }
    return (
        <div>
            <button
                type="button"
                onClick={() => setOpen(value => !value)}
                aria-expanded={open}
                className="flex items-center gap-1 rounded-md text-2xs text-fg-subtle transition-colors hover:text-fg-muted"
            >
                <ChevronDown className={`h-3 w-3 transition-transform ${open ? "" : "-rotate-90"}`} />
                {t("storyInspector.textId")}
            </button>
            {open && (
                <div className="mt-1 flex items-center gap-2 rounded-md border border-edge bg-surface-raised px-2.5 py-1.5">
                    <span className="min-w-0 flex-1 truncate font-mono text-2xs text-fg-muted" data-tip={props.text.textId}>
                        {props.text.textId}
                    </span>
                    <button
                        type="button"
                        data-tip={t("common.copy")}
                        aria-label={t("common.copy")}
                        onClick={() => void navigator.clipboard?.writeText(props.text.textId)}
                        className="shrink-0 rounded-md p-0.5 text-fg-subtle transition-colors hover:bg-fill hover:text-fg-muted"
                    >
                        <Copy className="h-3 w-3" />
                    </button>
                </div>
            )}
        </div>
    );
}

function LabeledTextarea(props: { label: string; value: string; onChange: (value: string) => void; className?: string }) {
    return (
        <div>
            <label className={FIELD_LABEL_CLASS}>{props.label}</label>
            <textarea
                className={[TEXTAREA_CLASS, props.className ?? ""].join(" ")}
                value={props.value}
                onChange={event => props.onChange(event.target.value)}
            />
        </div>
    );
}

/**
 * A titled, boxed group used to organise the compact action editor into scannable
 * sections (Basics / Appearance / Motion / Transition / Timing / ...).
 */
/**
 * The inspector's voice region: the current take's state in the primary locale, an audition
 * play/stop button when a take exists, and a jump to the voice table where binding lives. Assignment
 * stays import-first in the voice table (no inline assignment, `dialogue.voiceAssetId` is not revived).
 * Hidden when the project has no voiced language or the block carries no voiceable line.
 */
function VoiceInspectorSection({ block }: { block: StoryBlock }) {
    const { t } = useTranslation();
    const voice = useStoryVoiceState(block);
    if (!voice.segment || !voice.primary) {
        return null;
    }
    const statusLabel = voice.stale
        ? t("storyInspector.voice.stale")
        : voice.hasTake
            ? t("storyInspector.voice.voiced")
            : t("storyInspector.voice.none");
    const statusClass = voice.stale ? "text-warning" : voice.hasTake ? "text-fg" : "text-fg-subtle";
    return (
        <Section
            title={t("storyInspector.section.voice")}
            right={
                <button
                    type="button"
                    className="grid h-6 w-6 place-items-center rounded-md text-fg-muted transition-colors hover:bg-fill hover:text-fg"
                    data-tip={t("storyInspector.voice.openTable")}
                    aria-label={t("storyInspector.voice.openTable")}
                    onClick={voice.openVoiceTable}
                >
                    <ExternalLink className="h-3.5 w-3.5" />
                </button>
            }
        >
            <div className="flex items-center gap-2">
                <Mic className={`h-4 w-4 shrink-0 ${statusClass}`} />
                <span className={`min-w-0 flex-1 truncate text-sm ${statusClass}`}>{statusLabel}</span>
                {voice.hasTake ? (
                    <button
                        type="button"
                        className={`grid h-7 w-7 shrink-0 place-items-center rounded-md border border-edge bg-surface-raised transition-colors hover:text-fg ${voice.isPlaying ? "text-primary" : "text-fg-muted"}`}
                        data-tip={voice.isPlaying ? t("story.rows.voiceStop") : t("story.rows.voicePlay")}
                        aria-label={voice.isPlaying ? t("story.rows.voiceStop") : t("story.rows.voicePlay")}
                        onClick={voice.toggleAudition}
                    >
                        {voice.isPlaying ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>
                ) : null}
            </div>
        </Section>
    );
}

/** Merge a patch into a transition/transform props record, dropping empty values. */
function mergeParams(
    current: Record<string, StoryLiteralValue> | undefined,
    patch: Record<string, StoryLiteralValue | undefined>,
): Record<string, StoryLiteralValue> | undefined {
    const next: Record<string, StoryLiteralValue> = { ...(current ?? {}) };
    for (const [key, val] of Object.entries(patch)) {
        if (val === undefined || val === "") {
            delete next[key];
        } else {
            next[key] = val;
        }
    }
    return Object.keys(next).length > 0 ? next : undefined;
}

function paramNumber(props: Record<string, StoryLiteralValue> | undefined, key: string): number | undefined {
    const value = props?.[key];
    if (typeof value === "number") {
        return value;
    }
    if (typeof value === "string") {
        const numeric = Number(value);
        return Number.isFinite(numeric) ? numeric : undefined;
    }
    return undefined;
}

function paramString(props: Record<string, StoryLiteralValue> | undefined, key: string, fallback: string): string {
    const value = props?.[key];
    if (typeof value === "string") {
        return value;
    }
    return typeof value === "number" ? String(value) : fallback;
}

function paramBool(props: Record<string, StoryLiteralValue> | undefined, key: string): boolean {
    return props?.[key] === true || props?.[key] === "true";
}
