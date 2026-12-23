import type { BlueprintDebugEvent } from "@shared/types/blueprint/debug";
import type {
    BlueprintOpenExternalRequest,
    BlueprintOpenExternalResult,
} from "@shared/types/blueprint/externalLink";
import {
    SCREENSHOT_UNSUPPORTED_MESSAGE,
    type BlueprintOpenScreenshotsResult,
    type BlueprintScreenshotResult,
} from "@shared/types/blueprint/screenshot";
import type {
    BlueprintNetworkFetchRequest,
    BlueprintNetworkFetchResult,
} from "@shared/types/blueprint/network";
import type {
    BlueprintPointerMoveEasing,
    BlueprintPointerMoveRequest,
    BlueprintPointerMoveResult,
} from "@shared/types/blueprint/pointer";

/** How a Move Mouse request travels; shared by both pointer entry points. */
export type BlueprintPointerMoveOptions = {
    durationSeconds?: number;
    easing?: BlueprintPointerMoveEasing;
};
import {
    normalizeBlueprintImageAssetValue,
    normalizeBlueprintRGBAColor,
    blueprintRectCenter,
    normalizeRectExtent,
    toBlueprintImageAsset,
    type BlueprintElementRef,
    type BlueprintRect,
    type BlueprintVector2D,
    type BlueprintImageAsset,
    type BlueprintRGBAColor,
    type BlueprintSoundHandle,
} from "@shared/types/blueprint/valueTypes";
import {
    findBlueprintCharacterInfo,
    normalizeBlueprintCharacterInfo,
    type BlueprintCharacterInfo,
} from "@shared/types/blueprint/characterInfo";
import { translate } from "@/lib/i18n";
import { truncateDebugEventMessage } from "./DebugBridge";
import { widgetKindName } from "../blueprint-nodes/widgetKindName";
import {
    BLUEPRINT_GAME_CHARACTERS_STATE_KEY,
    BLUEPRINT_GAME_CHOICE_COUNT_STATE_KEY,
    BLUEPRINT_GAME_DIALOG_NARRATOR_STATE_KEY,
    BLUEPRINT_GAME_DIALOG_TEXT_STATE_KEY,
    BLUEPRINT_GAME_DIALOG_WAITING_STATE_KEY,
    BLUEPRINT_GAME_NAMETAG_STATE_KEY,
    BLUEPRINT_GAME_NOTIFICATIONS_STATE_KEY,
    BLUEPRINT_GAME_SPEAKER_AVATAR_STATE_KEY,
    BLUEPRINT_GAME_SPEAKER_COLOR_STATE_KEY,
    BLUEPRINT_GAME_NVL_MODE_STATE_KEY,
    BLUEPRINT_GAME_TEXT_READ_STATE_KEY,
    BLUEPRINT_TEXT_READ_PERSISTENCE_KEY,
} from "@shared/types/blueprint/hostApi";
import {
    BUILTIN_AUDIO_TRACKS,
    resolveAudioTrack,
    resolveAudioTrackPlayback,
    resolveMixedElementVolume,
    type AudioMixPreferences,
    type ProjectAudioTrack,
} from "@shared/types/audioTrack";
import { blueprintValuesEqual } from "@shared/blueprint/blueprintValueEquality";
import type { GameStorageDurability } from "@shared/types/gameRuntime";
import { LOCALE_STORAGE_KEY, type GameLocalizationBundle } from "@shared/types/localization";
import { VOICE_LOCALE_STORAGE_KEY, type VoiceLocaleEntry } from "@shared/types/voice";
import type { UIDocument, UIElement } from "@shared/types/ui-editor/document";
import { readUITextSite, resolveUITextWords, uiTextSiteOf, type UITextWordsHost } from "@shared/types/ui-editor/textSource";
import { readRuntimeLocale } from "@/lib/ui-editor/runtime/localization/runtimeLocale";
import {
    buildUIWidgetAddress,
    readUIWidgetAddress,
    readUIWidgetAddressElementId,
} from "@shared/types/ui-editor/widgetAddress";
import {
    findUISurfaceActionEnablement,
    resolveSurfaceActionBindings,
} from "@shared/types/ui-editor/inputAction";
import {
    getSharedInputHoldTracker,
    isInputBindingHeld,
} from "@/lib/ui-editor/runtime/input/inputHoldState";
import { readCurrentInputDevice } from "@/lib/ui-editor/runtime/input/inputDeviceState";
import { getGamepadAxis, isGamepadButtonHeld, isGamepadConnected } from "@/lib/ui-editor/runtime/input/gamepadState";
import { formatBlueprintGamepadButton, formatBlueprintGamepadAxis } from "@shared/types/blueprint/gamepad";
import { hitChainHasOperableElement } from "@/lib/ui-editor/runtime/input/surfaceInputActions";
import { readSurfaceHitChain } from "@/lib/ui-editor/runtime/input/surfaceInputDom";
import { isListLikeWidgetType, type UIListScrollMetrics } from "@shared/types/ui-editor/list";
import { resolveUIStruct } from "@shared/types/ui-editor/builtinStructs";
import { makeDefaultStructItem, type UIStructDef } from "@shared/types/ui-editor/struct";
import { isWidgetTypeOf } from "@shared/types/ui-editor/widgetInheritance";
import { normalizeElementEffectValues, type ElementEffectValues } from "@shared/types/ui-editor/effects";
import type {
    UIDisplayableBaseTransform,
    UIDisplayableMotionOverride,
    UIDisplayableMotionTarget,
    UIDisplayableMotionTransition,
    UIVideoPlaybackReading,
    WidgetRuntimeStateStore,
} from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateStore";
import type { ScopeStoreBridge } from "./ScopeStoreBridge";
import { isAppearanceCapableElementType } from "./appearanceCapableWidgets";
import { finalDisplayableMotionValue } from "@/lib/ui-editor/runtime/displayableMotion";
import { getElementSurfaceTopLeftEx } from "@/lib/ui-editor/layout/elementSurfaceGeometry";
import { measureElementSurfaceRect, surfacePointToClientPoint } from "@/lib/ui-editor/runtime/surfaceMeasurement";
import { getTextProps } from "@/lib/ui-editor/widget-modules/builtin/text/helpers";
import { getSliderProps } from "@/lib/ui-editor/widget-modules/builtin/slider/helpers";
import { getListProps, resolveListItemsBindingArray } from "@/lib/ui-editor/widget-modules/builtin/list/helpers";
import { getButtonProps } from "@/lib/ui-editor/widget-modules/builtin/button/helpers";
import { getContainerProps } from "@/lib/ui-editor/widget-modules/builtin/container/helpers";
import { getFrameProps } from "@/lib/ui-editor/widget-modules/builtin/frame/helpers";
import { getRectangleLikeProps } from "@/lib/ui-editor/widget-modules/shared/chrome/rectangleHelpers";
import { buildImageFillPropsChange } from "@/lib/ui-editor/widget-modules/shared/chrome/imageFillProps";
import { IMAGE_FILL_MODES, type ImageFill, type ImageFillCropPlacement, type ImageFillMode } from "@shared/types/ui-editor/imageFill";
import { DEFAULT_RECTANGLE_CROP_PLACEMENT } from "@shared/types/ui-editor/rectangleLike";
import type {
    TextAlign,
    TextVerticalAlign,
    TextWidgetProps,
    TextWrapMode,
} from "@/lib/ui-editor/widget-modules/builtin/text/types";
import type { UISliderRuntimeValue, UISliderWidgetProps } from "@shared/types/ui-editor/slider";
import { resolveSliderRuntimeValue } from "@shared/types/ui-editor/slider";
import type { UISwitchRuntimeValue, UISwitchWidgetProps } from "@shared/types/ui-editor/switch";
import { normalizeVideoProps, UI_VIDEO_ELEMENT_TYPE, type UIVideoWidgetProps } from "@shared/types/ui-editor/video";
import { normalizeSwitchProps, resolveSwitchRuntimeValue } from "@shared/types/ui-editor/switch";
import type { UITextInputRuntimeValue, UITextInputWidgetProps } from "@shared/types/ui-editor/textInput";
import { normalizeTextInputProps, resolveTextInputRuntimeValue } from "@shared/types/ui-editor/textInput";
import type { DevModeStartStoryRequest } from "@shared/types/devMode";
import type {
    AutoSaveEntry,
    SaveRecordLine,
    SaveRecordPlaytime,
    SaveRecordStory,
    SaveRecordTimes,
} from "@shared/types/saves";
import type { GameProgressImportOutcome } from "@shared/types/gameProgress";
import {
    isAppearanceModel,
    isButtonCursorValue,
    type AppearanceFieldTransition,
    type AppearanceModel,
    type AppearancePropertyGroup,
    type AppearanceVariant,
    type ButtonCursorValue,
    type TextAppearancePropertyKey,
} from "@shared/types/ui-editor/appearance";
import {
    DEFAULT_SYSTEM_INTERACTION_SIGNALS,
    type SystemInteractionSignals,
} from "@/lib/ui-editor/runtime/appearance/SystemInteractionState";
import {
    resolveAppearanceDisplayableOpacity,
    resolveImageDisplayableOpacityKeys,
    resolveImageRectangleLike,
} from "@/lib/ui-editor/runtime/appearance/AppearanceResolver";
import {
    createInitialButtonAppearance,
    ensureButtonAppearanceHasAllKeys,
    isUsableAppearanceModel,
    syncTextAppearanceDefaultRowsFromProps,
} from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";

export type DevModeWidgetRuntimePatch = {
    /**
     * Widget props this drawing has written over the authored ones.
     *
     * The other fields here are single facts about a widget; this one is the widget's own property
     * bag, and it is here rather than written onto the element record for the reason the whole patch
     * exists: the record is the *document*, shared by every drawing of it. Writing text onto a
     * component's element made all six placements of that component show the sixth one's text, and
     * it also meant a running game was quietly editing the file the author saved.
     *
     * Only the props a write changed, key by key, and each key whole. A prop that is a group of
     * fields - `imageFill`, `appearance`, `effects`, a frame's `params` - is one prop here: a write
     * that changes one field of it writes the whole group, built from the group this drawing shows
     * now, so the fields it did not mention are the drawing's rather than the author's. The drawing
     * lays these over the record one key at a time and so does every reader, which is why a group
     * is never merged field by field anywhere: `appearance` (variants, rows, conditions) has no such
     * merge that means anything, and one place merging deeper than the rest would paint something
     * other than what a graph reads back.
     */
    props?: Record<string, unknown>;
    display?: boolean;
    visible?: boolean;
    enabled?: boolean;
    frame?: {
        targetSurfaceId?: string | null;
        params?: Record<string, unknown>;
    };
    layout?: Partial<Pick<BlueprintDisplayableProperties["bounds"], "x" | "y" | "width" | "height">> &
        Partial<Pick<BlueprintDisplayableProperties, "rotation" | "opacity">>;
};

/**
 * One write laid over what a drawing already had, later winning.
 *
 * `props` is merged rather than replaced: each write states only the properties it changed, and a
 * shallow spread would drop everything an earlier write had put there. The merge goes one key deep
 * and no further - see {@link DevModeWidgetRuntimePatch.props} for why a group of fields is written
 * whole instead. Every other field is one fact, so last-writer-wins is what they mean.
 *
 * The one merge there is. A host keeps the patches its drawings are painted from and a host API
 * reads them back, and the two have to agree on what a sequence of writes adds up to - a second
 * merge rule anywhere would make a widget read back something other than what is on screen.
 */
export function mergeWidgetPatch(
    previous: DevModeWidgetRuntimePatch | undefined,
    patch: DevModeWidgetRuntimePatch,
): DevModeWidgetRuntimePatch {
    const merged: DevModeWidgetRuntimePatch = { ...(previous ?? {}), ...patch };
    if (previous?.props || patch.props) {
        merged.props = { ...(previous?.props ?? {}), ...(patch.props ?? {}) };
    }
    return merged;
}

/**
 * Whether laying `patch` over what a drawing already had leaves it holding the same: every field
 * the write states, the drawing already shows.
 *
 * Such a write changes nothing on screen, so it is not a write. A graph that keeps a widget in step
 * by polling - a quick menu reading the skip state every quarter of a second and setting the
 * indicator's visibility each time - set the same value over and over, and every time the table
 * became a new object: the whole game surface drew again four times a second while the player sat
 * reading one line, MEASURED in a ported game in Dev Mode.
 */
export function isWidgetPatchUnchanged(
    previous: DevModeWidgetRuntimePatch | undefined,
    patch: DevModeWidgetRuntimePatch,
): boolean {
    return previous !== undefined && blueprintValuesEqual(mergeWidgetPatch(previous, patch), previous);
}

/** How the widget readers below see a drawing's runtime patches: one address at a time. */
type WidgetPatchReader = { get(address: string): DevModeWidgetRuntimePatch | undefined };

export type BlueprintElementFlushPayload = {
    element: BlueprintElementRef;
};

export type BlueprintTextProperties = Pick<
    TextWidgetProps,
    | "text"
    | "fontAssetId"
    | "fontSize"
    | "fontWeight"
    | "color"
    | "textAlign"
    | "textVerticalAlign"
    | "lineHeight"
    | "textWrapMode"
    | "effects"
>;

export type BlueprintTextPropertiesPatch = Partial<BlueprintTextProperties>;

export type BlueprintSliderProperties = UISliderRuntimeValue;

export type BlueprintSliderPropertiesPatch = Partial<Pick<UISliderWidgetProps, "value" | "min" | "max" | "step">>;

export type BlueprintSwitchProperties = UISwitchRuntimeValue;

/**
 * Only `checked`. `interactionDisabled` stays an authored prop - the runtime value carries nothing
 * else, so patching it here would be silently dropped.
 */
export type BlueprintSwitchPropertiesPatch = Partial<Pick<UISwitchWidgetProps, "checked">>;

export type BlueprintTextInputProperties = UITextInputRuntimeValue;

/**
 * Only `value` - the runtime value carries nothing else, so patching `placeholder`/`readOnly`/
 * `disabled` here would be silently dropped. Those stay authored props, and an author who needs
 * them to react at runtime binds them to a graph (the Literal/Bound chip) instead.
 */
export type BlueprintTextInputPropertiesPatch = Partial<Pick<UITextInputWidgetProps, "value">>;

export type BlueprintListProperties = {
    items: unknown[];
    selectedIndex: number;
    /**
     * The shape the list declares, or null when it declares none.
     *
     * Carried with the items rather than fetched separately, because every node that reads a field
     * needs both and reading them apart is how the two drift: a graph that sorted by a field the
     * list no longer declares would sort by nothing and report success.
     */
    struct: UIStructDef | null;
    /**
     * Where the list has got to along its axis, as it last measured itself.
     *
     * A list that has not been rendered - or has been rendered somewhere with no runtime store, like
     * a Surface thumbnail - reports at-rest rather than nothing, so a graph asking gets the answer
     * for a list that cannot scroll instead of an undefined it has no way to branch on.
     */
    scroll: UIListScrollMetrics;
};

export type BlueprintDisplayableProperties = {
    position: { x: number; y: number };
    offset: { x: number; y: number };
    /**
     * The extent the widget covers, never negative. The authored layout may hold a negative width
     * or height - that is how a widget dragged past its own origin is stored - and `position`
     * already reports the true top-left, so reporting the raw sign here would have described a
     * rectangle whose right edge sits left of its left edge.
     */
    size: { width: number; height: number };
    bounds: BlueprintRect;
    rotation: number;
    opacity: number;
    display: boolean;
    visible: boolean;
};

export type BlueprintDisplayablePropertiesPatch = Partial<{
    x: number;
    y: number;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    rotation: number;
    opacity: number;
    display: boolean;
    visible: boolean;
}>;

export type BlueprintDisplayableMotionRequest = {
    id?: string;
    target: UIDisplayableMotionTarget;
    transition: UIDisplayableMotionTransition;
    resetOnComplete?: boolean;
    commitLayoutOnComplete?: Partial<Pick<BlueprintDisplayablePropertiesPatch, "x" | "y">>;
};

export type BlueprintWidgetCommonProperties = {
    visible: boolean;
    enabled: boolean;
    variantId: string | null;
};

export type BlueprintButtonProperties = {
    label: string;
    cursor: ButtonCursorValue;
};

export type BlueprintContainerProperties = {
    clipContent: boolean;
};

export type BlueprintImageProperties = {
    asset: BlueprintImageAsset | null;
    /** Legacy patch/read alias kept so older saved graph nodes can still run. */
    assetId: string | null;
    fitMode: ImageFillMode;
    cropRect: ImageFillCropPlacement;
    flipX: boolean;
    flipY: boolean;
};

export type BlueprintFrameProperties = {
    targetSurfaceId: string | null;
    params: Record<string, unknown>;
};

/**
 * A video widget as a graph reads it.
 *
 * Two halves read from two places. Where the clip is, how long it is and whether it is playing or
 * has played to its end are read from the drawn element when asked, so they are the moment's answer,
 * and a video with nothing drawn reads as at rest. The volume, mute, loop and speed are the widget's
 * props as this drawing has them: what the author set, under whatever a graph has set since. The
 * volume is the widget's own, before the player's volume settings are applied to it.
 */
export type BlueprintVideoProperties = UIVideoPlaybackReading & {
    volume: number;
    muted: boolean;
    loop: boolean;
    playbackRate: number;
};

/** The video props a graph may set; each is kept to the range the widget accepts (`normalizeVideoProps`). */
export type BlueprintVideoPropertiesPatch = Partial<Pick<UIVideoWidgetProps, "volume" | "muted" | "loop" | "playbackRate">>;

/**
 * One thing a graph asks of a video widget's playback.
 *
 * Asked, not carried out on the spot: the widget carries it out as soon as it has a clip to carry it
 * out on, so a Play sent from the widget's own Init, before the clip has loaded, still starts it.
 * `stop` pauses and returns to the start. `seek` is in seconds from the start of the clip, kept
 * inside the clip by the widget - the side that knows how long it is.
 */
export type BlueprintVideoCommand =
    | { kind: "play" }
    | { kind: "pause" }
    | { kind: "stop" }
    | { kind: "seek"; seconds: number };

export type BlueprintGamePreferenceKey =
    | "autoForward"
    | "skip"
    /**
     * Studio's own, not the engine's: skipping stops at a line the player has not read.
     *
     * It lives in the engine's preference store all the same (see `preferenceRuntime`), which is
     * what lets it reach this API, the `gamePreferenceChanged` event and the project's preference
     * defaults through exactly the same plumbing as the twelve the engine defines.
     */
    | "skipReadText"
    /**
     * Studio's own: the game's whole output goes quiet while its window is not the one the player is
     * working in. What acts on it is the host's output gate (`focusMute`), not the engine.
     */
    | "muteOnWindowBlur"
    /**
     * Studio's own, and transient: the skip run is going. Writing it is the equivalent of holding
     * the skip key, and the host clears it whenever the run ends - a guard stopping it, the game
     * leaving the stage, the window losing focus. Never persisted (see `@shared/types/preference`).
     */
    | "skipping"
    /**
     * Studio's own: the engine keeps this in `game.config`, not in its preference store, so the
     * host copies it across on every change (see `preferenceRuntime`).
     */
    | "autoForwardDelay"
    | "showDialog"
    | "gameSpeed"
    | "cps"
    /** Milliseconds a newly typed character takes to fade in; `0` types it at full strength. */
    | "textRevealDuration"
    | "voiceVolume"
    | "voiceFadeDuration"
    | "voiceEndMode"
    | "bgmVolume"
    | "soundVolume"
    | "globalVolume"
    | "skipDelay"
    | "skipInterval";

export type BlueprintGamePreferenceVoiceEndMode = "fade" | "stop" | "none";

export type BlueprintGamePreferenceValue = boolean | number | BlueprintGamePreferenceVoiceEndMode;

/** One mount, as the host receives it: the options below, resolved, plus who is responsible for it. */
export type BlueprintLayerShowRequest = {
    surfaceId: string;
    props: Record<string, unknown>;
    modal: boolean;
    dismissible: boolean;
    group: string | null;
    /** The runtime scope that asked for this layer; the layer closes when that scope does. */
    ownerScopeId: string;
};

/** How a layer is put up. Everything but the page itself has a default. */
export type BlueprintLayerShowOptions = {
    /** Everything below goes inert and the keys belong to this layer. */
    modal?: boolean;
    /** Whether Go back closes it. Default true. */
    dismissible?: boolean;
    /** Mutual-exclusion group; a second layer of an occupied group queues behind the first. */
    group?: string | null;
};

export type BlueprintHostApiRuntime = {
    navigation: {
        openSurface: (surfaceId: string, props?: unknown) => Promise<void>;
        /** `openSurface`, after which the page that was on top is no longer in the stack. */
        replaceSurface: (surfaceId: string, props?: unknown) => Promise<void>;
        getPageProps: () => Record<string, unknown>;
        pageBack: () => Promise<void>;
        clearPages: () => Promise<void>;
        clearGameOverlay: () => Promise<void>;
        quitApplication: () => Promise<void>;
        getFullscreen: () => Promise<boolean>;
        setFullscreen: (fullscreen: boolean) => Promise<void>;
        /** The sizes worth offering, ascending. Empty where the shell has no window to size. */
        getWindowScaleOptions: () => Promise<number[]>;
        getWindowScale: () => Promise<number>;
        setWindowScale: (scale: number) => Promise<void>;
        getWindowSize: () => Promise<{ width: number; height: number }>;
        setWindowSize: (width: number, height: number) => Promise<void>;
        /**
         * Open one web address in the player's browser.
         *
         * The host does not decide: it hands the request to whatever the shell supplied, and the
         * shell's own process checks it against the addresses the build declared. Nothing here
         * consults the project's network setting, because no request is made - see
         * `@shared/types/blueprint/externalLink`.
         */
        openExternal: (request: BlueprintOpenExternalRequest) => Promise<BlueprintOpenExternalResult>;
        /**
         * Write a picture of the frame the player is looking at, and say where it went.
         *
         * The shell decides where: a path chosen in a graph would be a path a graph could write
         * anywhere the player's account can. See `@shared/types/blueprint/screenshot`.
         */
        saveScreenshot: () => Promise<BlueprintScreenshotResult>;
        /** Show the player the folder those pictures are in. */
        openScreenshotsFolder: () => Promise<BlueprintOpenScreenshotsResult>;
        /**
         * Whether this game's window is the one the player is working in right now.
         *
         * True wherever the shell cannot tell, which is the honest reading of "there is no window
         * to be behind": a story preview inside Studio is always the thing being looked at.
         */
        isWindowFocused: () => Promise<boolean>;
    };
    /** Surfaces stacked over the page lane. See the `layers` family in `@shared/types/blueprint/hostApi`. */
    layers: {
        /** Put a page up as a layer and return the handle that names it. */
        show: (surfaceId: string, props?: unknown, options?: BlueprintLayerShowOptions) => Promise<string>;
        /** Take that layer down, settling once it has finished animating out. */
        hide: (handle: string) => Promise<void>;
        /** Take a whole group down - what is on screen and what is queued behind it. */
        hideGroup: (group: string) => Promise<void>;
        /** Wait for that layer to close and read what it closed with. Null for a handle already gone. */
        wait: (handle: string) => Promise<unknown>;
        /** Close the layer the calling graph runs in. A no-op with a warning anywhere else. */
        closeSelf: (result?: unknown) => Promise<void>;
        isMounted: (handle: string) => boolean;
    };
    widget: {
        setVisible: (elementId: string, visible: boolean) => Promise<void>;
        setEnabled: (elementId: string, enabled: boolean) => Promise<void>;
        /** `null` clears runtime override and restores authored default variant resolution. */
        setVariant: (elementId: string, variantId: string | null, options?: { waitForTransition?: boolean }) => Promise<void>;
        getCommonProperties: (elementId: string) => BlueprintWidgetCommonProperties;
        getTextProperties: (elementId: string) => BlueprintTextProperties;
        setTextProperties: (elementId: string, patch: BlueprintTextPropertiesPatch) => Promise<void>;
        getButtonProperties: (elementId: string) => BlueprintButtonProperties;
        setButtonProperties: (elementId: string, patch: Partial<BlueprintButtonProperties>) => Promise<void>;
        getContainerProperties: (elementId: string) => BlueprintContainerProperties;
        setContainerProperties: (elementId: string, patch: Partial<BlueprintContainerProperties>) => Promise<void>;
        getImageProperties: (elementId: string) => BlueprintImageProperties;
        setImageProperties: (elementId: string, patch: Partial<BlueprintImageProperties>) => Promise<void>;
        getSliderProperties: (elementId: string) => BlueprintSliderProperties;
        setSliderProperties: (elementId: string, patch: BlueprintSliderPropertiesPatch) => Promise<void>;
        getSwitchProperties: (elementId: string) => BlueprintSwitchProperties;
        setSwitchProperties: (elementId: string, patch: BlueprintSwitchPropertiesPatch) => Promise<void>;
        getTextInputProperties: (elementId: string) => BlueprintTextInputProperties;
        setTextInputProperties: (elementId: string, patch: BlueprintTextInputPropertiesPatch) => Promise<void>;
        getListProperties: (elementId: string) => BlueprintListProperties;
        setListItems: (elementId: string, items: readonly unknown[]) => Promise<void>;
        setListSelectedIndex: (elementId: string, index: number) => Promise<void>;
        scrollListToIndex: (elementId: string, index: number) => Promise<void>;
        scrollListToTop: (elementId: string) => Promise<void>;
        scrollListToBottom: (elementId: string) => Promise<void>;
        getDisplayableProperties: (elementId: string) => BlueprintDisplayableProperties;
        /**
         * What the widget currently covers on screen, in the coordinates of the surface it is on,
         * or `null` when nothing is painted for it.
         *
         * Separate from {@link getDisplayableProperties} because the two answer different
         * questions. That one reads the document - where the author put the widget - and is the
         * right answer for layout arithmetic. This one measures the DOM, so it accounts for a
         * motion in flight, an appearance variant that shifted the widget, a text box sized to its
         * own words, and which row of a list an instance ended up on.
         */
        getMeasuredRect: (elementId: string) => BlueprintRect | null;
        setDisplayableProperties: (elementId: string, patch: BlueprintDisplayablePropertiesPatch) => Promise<void>;
        animateDisplayable: (elementId: string, request: BlueprintDisplayableMotionRequest) => Promise<UIDisplayableMotionOverride>;
        stopDisplayableAnimation: (animationId: string) => Promise<void>;
        getFrameProperties: (elementId: string) => BlueprintFrameProperties;
        setFrameProperties: (elementId: string, patch: Partial<BlueprintFrameProperties>) => Promise<void>;
        getVideoProperties: (elementId: string) => BlueprintVideoProperties;
        setVideoProperties: (elementId: string, patch: BlueprintVideoPropertiesPatch) => Promise<void>;
        /** Play, pause, stop or seek a video widget. Settles once asked, not once playback has started. */
        controlVideo: (elementId: string, command: BlueprintVideoCommand) => Promise<void>;
    };
    state: {
        get: (scope: string, key: string) => unknown;
        set: (scope: string, key: string, value: unknown) => void;
    };
    persistence: {
        get: (key: string) => Promise<unknown>;
        set: (key: string, value: unknown) => Promise<void>;
    };
    localization: {
        /** Localization setup of the running game, or null when the project has none. */
        getConfig: () => GameLocalizationConfigSnapshot | null;
        /** Effective current locale (stored player choice, else the source locale). */
        getLocale: () => Promise<string>;
        /** Persist the player's language choice; callers validate against getConfig(). */
        setLocale: (code: string) => Promise<void>;
    };
    /**
     * Voice-over: which dub the player hears, and replaying a take on demand.
     *
     * Separate from `localization` because dub language and subtitle language are separate player
     * choices - a game may be read in English and heard in Japanese.
     */
    voice: {
        /** The dub languages this build ships, in project order. Empty when the game has no voice. */
        listLocales: () => VoiceLocaleEntry[];
        /** Effective dub language: the stored player choice when the build ships it, else the first. */
        getLocale: () => Promise<string>;
        /** Persist the player's dub choice. Takes effect from the next spoken line - no restart. */
        setLocale: (code: string) => Promise<void>;
        /**
         * Play one line's take in the current dub language, on that speaker's bus.
         *
         * The id is a voice unit id - the same id a backlog entry reports as `voiceId` - which is why
         * a replay button is built from this rather than from the entry's resolved URL. Resolves to
         * false when the line has no take in the current language.
         */
        play: (unitId: string) => Promise<boolean>;
        /**
         * Play one choice option's take, at most one instance of that option at a time.
         *
         * Same clip and same bus as {@link play}; what differs is the bookkeeping a menu needs. A
         * hover fires as often as the pointer crosses a row, so a line already speaking is left
         * alone rather than restarted, and it answers false. `interruptOthers` stops the takes of
         * the *other* options - the author's call, because a menu that reads each option over the
         * last is as deliberate a design as one that speaks a single line at a time.
         */
        playChoice: (unitId: string, options?: { interruptOthers?: boolean }) => Promise<boolean>;
    };
    frame: {
        getParam: (key: string) => unknown;
        emit: (eventName: string, data: unknown) => Promise<void>;
    };
    game: {
        /**
         * Begin a story. `options.inheritSavedGame` carries a save's saved-scope values and visited
         * scenes into the new game - see the `Inherit From` pin - and carries nothing else.
         */
        startStory: (
            request: DevModeStartStoryRequest,
            options?: { inheritSavedGame?: unknown },
        ) => Promise<void>;
        /** The running playthrough as a serialized game, or null when none is running. */
        captureRun: () => unknown | null;
        /** The serialized game stored in a slot, or null when there is no such slot. */
        readSaveGame: (id: string) => Promise<unknown | null>;
        isInGame: () => boolean;
        isGameOverlay: () => boolean;
        quit: (surfaceId: string) => Promise<void>;
        writeSave: (id: string, metadata?: unknown, screenshot?: boolean) => Promise<void>;
        /** False when the save was not applied - the player and the author have both been told. */
        loadSave: (id: string) => Promise<boolean>;
        deleteSave: (id: string) => Promise<void>;
        listSaveIds: () => Promise<string[]>;
        getSaveMetadata: (id: string) => Promise<unknown>;
        /** When a slot was written, or null when there is no such slot. */
        getSaveTimes: (id: string) => Promise<SaveRecordTimes | null>;
        /** Where a slot stopped, or null when there is no such slot. */
        getSaveLine: (id: string) => Promise<SaveRecordLine | null>;
        /** Which story a slot was written in, or null when there is no such slot. */
        getSaveStory: (id: string) => Promise<SaveRecordStory | null>;
        /** How long a slot was played, or null when there is no such slot. */
        getSavePlaytime: (id: string) => Promise<SaveRecordPlaytime | null>;
        /** The running playthrough's playtime, in seconds. */
        getPlaytime: () => number;
        /** Seconds ever spent in this project, across every playthrough. */
        getTotalPlaytime: () => number;
        getSavePreview: (id: string) => Promise<BlueprintImageAsset | null>;
        /** Write an autosave into the reserved ring now, regardless of the timer. */
        writeAutoSave: () => Promise<void>;
        /** The reserved autosave ring, newest first. Never overlaps `listSaveIds`. */
        listAutoSaves: () => Promise<AutoSaveEntry[]>;
        /**
         * The backlog behind the play head, oldest first.
         *
         * From engine 0.26.0 this stops at the head: after the player steps back, the lines they
         * stepped past are no longer in here, they are in {@link getFuture}. Before anyone steps
         * back - which is every ordinary playthrough - the two are the whole backlog and nothing.
         */
        getHistory: () => Promise<BlueprintGameHistoryEntry[]>;
        /** The lines ahead of the play head, nearest first. Empty until the player steps back. */
        getFuture: () => Promise<BlueprintGameHistoryEntry[]>;
        /** Jump back to a history entry by id; omit the id to undo the last entry. */
        restoreHistory: (id?: string) => Promise<void>;
        /** Step the play head forward one line, back over a line the player has already read. */
        redoHistory: () => Promise<void>;
        canUndoHistory: () => boolean;
        canRedoHistory: () => boolean;
        getNametag: () => string | null;
        /**
         * The speaking character's dialog avatar, or null. Already keyed on the differential the
         * character is currently wearing - the engine resolves it off the live portrait element.
         */
        getSpeakerAvatar: () => BlueprintImageAsset | null;
        /**
         * The speaking character's authored accent colour, already in pin shape. Opaque white when
         * nobody is speaking, the narrator is, or the character has no colour - the pin it feeds is
         * a non-nullable RGBAColor, so "no colour" and "the default colour" are the same answer.
         */
        getSpeakerColor: () => BlueprintRGBAColor;
        /**
         * Has the line on screen finished revealing, with the dialog now waiting for the player.
         *
         * False while it is still typing, and false again the moment the next line mounts, so an
         * indicator bound to it needs no timer of its own. False with no dialog on screen at all.
         */
        isDialogWaiting: () => boolean;
        /**
         * The current line's text - the whole line, not the part revealed so far. Empty string when
         * no line is on screen.
         */
        getDialogText: () => string;
        /**
         * Does the current line have no speaker. Distinct from a null nametag, which a character
         * with a blank name also reports. False when no line is on screen.
         */
        isNarrator: () => boolean;
        /**
         * Any character by id, from the table mirrored into global state - the addressable read the
         * speaker-scoped getters above cannot do. Null when the id is empty, or names a character
         * that is not (or is no longer) in the project.
         */
        getCharacter: (characterId: string) => BlueprintCharacterInfo | null;
        getNotifications: () => BlueprintGameNotification[];
        /**
         * Add a line to the running game's notification stream - the one the engine's own notices
         * go into, so it is drawn by the Game UI notification slot (or the engine's own toast when
         * the project has none) and listed by `getNotifications` until it times out.
         *
         * `durationSeconds` undefined means the engine's default. Throws with no game running:
         * there is no stream to post into.
         */
        postNotification: (message: string, durationSeconds?: number) => void;
        getChoiceCount: () => number;
        isNvlMode: () => boolean;
        /** True while a dialog line is on screen and its message is marked read. */
        isCurrentTextRead: () => boolean;
        isTextRead: (textId: string) => boolean;
        /** Wipe the persisted text-read record (all stories). */
        clearTextRead: () => Promise<void>;
        /**
         * Has the player ever ENTERED this scene, by Studio scene id.
         *
         * Not the same question as `isTextRead`: that record is written when a line is displayed,
         * this one when a scene actually starts. Saved-domain, so loading an older save rewinds it.
         */
        isSceneVisited: (sceneId: string) => boolean;
        /**
         * One saved variable of the running playthrough, by the id a `savedVariableRef` names.
         *
         * `found` is false with no game running, and with an id this build's story does not
         * declare. The two are worth telling apart from a value: `null` and the declared default
         * are both real values a variable can hold, so neither can double as "there was nothing to
         * read". See the capability's own note for why this is read-only.
         */
        getSavedVariable: (variableId: string) => { value: unknown; found: boolean };
        /**
         * Write one saved variable of the running playthrough.
         *
         * Throws when there is no game, when the id names nothing this build declares, and when the
         * value cannot go into a save file. All three are authoring errors a button would otherwise
         * swallow; see the capability's own note for what a write from a screen does and does not do.
         */
        setSavedVariable: (variableId: string, value: unknown) => void;
        /**
         * Has the player ever PICKED this choice option, by the option row's Studio block id. The
         * one thing the text-read record structurally cannot answer - a menu that merely appeared
         * marks every option of it read.
         */
        isOptionPicked: (optionId: string) => boolean;
        /**
         * Wipe the visited record of the running game.
         *
         * Synchronous, unlike `clearTextRead`: the record lives in the live `Storable`, not in host
         * persistence, so there is nothing to await. It is also scoped to the running session - with
         * no game up there is no record, and the call is a no-op instead of an error.
         */
        clearVisited: () => void;
        /**
         * Has the player ever reached this ending, by the `ending` row's Studio block id.
         *
         * Project persistence rather than the save file, unlike the visited record above: an endings
         * screen reports what this player has ever seen, so loading an older save must not re-lock
         * anything. Needs no running story - a title screen asks it before the first game exists.
         */
        isEndingReached: (endingId: string) => boolean;
        /**
         * Is this DLC installed beside the running build, by the id the author gave it.
         *
         * The whole of what a game may ask about its DLC, and deliberately not "does the player own
         * it". Ownership is a storefront's fact and a plugin's to answer; what decides whether the
         * content is here is whether its file is, which is the question this asks. A build with no
         * DLC beside it answers false to everything, which is what a title screen wants before the
         * player has bought anything.
         */
        isDlcInstalled: (dlcId: string) => boolean;
        /**
         * Every ending one story declares, in document order, each row already carrying whether it
         * was reached. Empty for an unknown or unnamed story rather than an error.
         *
         * The list comes from the story document this build ships, so it can never offer an ending
         * the compiler does not emit, and it is available with no game running for the same reason
         * the reader above is.
         */
        listEndings: (storyId: string) => BlueprintStoryEnding[];
        /**
         * Forget one ending. Awaited, unlike `clearVisited`: this writes host persistence rather
         * than a live `Storable`, and a caller that navigates away on the next beat has to know the
         * write landed.
         */
        clearEndingState: (endingId: string) => Promise<void>;
        /** Wipe the whole endings record. The `Clear Text Read` of this family. */
        clearEndings: () => Promise<void>;
        choose: (index: number) => Promise<void>;
        next: () => Promise<void>;
        skip: () => Promise<void>;
        showDialog: () => Promise<void>;
        hideDialog: () => Promise<void>;
        toggleDialogDisplay: () => Promise<void>;
        setSentenceSpeed: (cps: number) => Promise<void>;
        getPreference: (key: BlueprintGamePreferenceKey) => BlueprintGamePreferenceValue;
        setPreference: (key: BlueprintGamePreferenceKey, value: BlueprintGamePreferenceValue) => Promise<void>;
    };
    sound: {
        play: (input: BlueprintSoundPlayInput) => Promise<BlueprintSoundHandle | null>;
        stop: (handle: BlueprintSoundHandle | null, fadeMs?: number) => Promise<void>;
        pause: (handle: BlueprintSoundHandle) => Promise<void>;
        resume: (handle: BlueprintSoundHandle) => Promise<void>;
        /** Ramp rather than jump when `fadeMs` is set - this is also the fade-out/duck node. */
        setVolume: (handle: BlueprintSoundHandle, volume: number, fadeMs?: number) => Promise<void>;
        /** Milliseconds from the start of the file, not from the clip's in point. */
        seek: (handle: BlueprintSoundHandle, timeMs: number) => Promise<void>;
        isPlaying: (handle: BlueprintSoundHandle) => boolean;
        /**
         * Set the music of the page the calling graph runs on, for as long as that page is open:
         * Play Page Music and Stop Page Music. What the page inspector's Music setting says, changed
         * at run time - it hands over and comes back with the page exactly as that does
         * (`runtime/app/pageMusic.ts`). While a game holds the screen the story decides the music,
         * and the request changes nothing; the node says so in the debug log.
         */
        setPageMusic: (request: BlueprintPageMusicRequest) => Promise<void>;
        /**
         * The volume a **host-owned** media element (the `nl.video` widget's `<video>`) must be set
         * to so it obeys the same mixer everything else does.
         *
         * A DOM element the host created sits on none of the engine's gain nodes, so the whole
         * product has to be computed and written to `element.volume`: the authored volume, times
         * every bus in the track's chain, times the player's slider for whichever seeded bus that
         * chain runs through, times master. Without this a muted game keeps playing video at full
         * volume. Pair it with {@link subscribeMixerChanges} - a value read once goes stale the
         * moment the player drags a slider, bus faders included.
         */
        resolveElementVolume: (input: { audioTrackId?: string | null; volume?: number | null }) => number;
        /** Fires when any preference feeding `resolveElementVolume` changes. Returns a disposer. */
        subscribeMixerChanges: (listener: () => void) => () => void;
        /**
         * An audio **track**'s own volume, 0..1 - one strip of the player's mixer.
         *
         * The player-facing counterpart of {@link setVolume}, which addresses one playing clip by
         * handle. A track is a bus every clip beneath it is routed through, so setting one applies
         * live to everything already playing and survives the clip that provoked it. This is what
         * makes "turn Alice down" expressible at all: the four fixed volume preferences can only
         * reach the three buses the engine seeds.
         *
         * An unknown or deleted track id reads as unity and writes nowhere, so a settings page
         * built against a track the author later removed degrades to an inert slider.
         */
        getTrackVolume: (trackId: string) => number;
        setTrackVolume: (trackId: string, volume: number) => Promise<void>;
    };
    /**
     * HTTP, for the Fetch node.
     *
     * The host does not issue the request itself: it hands it to whatever the shell supplied, which
     * on desktop and in Dev Mode is the main process (`onNetworkFetch`). Nothing here calls
     * `fetch()` - see `@shared/utils/blueprintNetworkFetch` for why the renderer must not.
     */
    network: {
        fetch: (request: BlueprintNetworkFetchRequest) => Promise<BlueprintNetworkFetchResult>;
    };
    /**
     * The read side of input routing, for `Is Action Held` and `Get Input Device`.
     *
     * The only part of the input model a graph can ask about rather than be told about. Everything
     * else in it is a dispatch - an action fires, a head runs - and none of that can answer "while
     * the gesture is down" or "with which hand", because a fired event leaves nothing behind that
     * says whether the hand is still there or what it was.
     *
     * Structural rather than a declared family in `@shared/types/blueprint/hostApi`, matching how
     * both nodes reach for it (see `BlueprintInputActionHostApi`): the contract there names
     * capabilities a host may or may not implement, and these are answered by the window every host
     * already has.
     */
    input: {
        isActionHeld: (actionId: string) => boolean;
        /**
         * Which device the player is using at this moment.
         *
         * One of the four values the `On Action` head's `source` pin carries, typed as a plain
         * string so a graph compares both against the same literals.
         */
        getDevice: () => string;
        isGamepadConnected: () => boolean;
        isGamepadButtonHeld: (button: string) => boolean;
        getGamepadAxis: (axis: string) => number;
    };
    /**
     * Moving the player's real cursor, for the Move Mouse family.
     *
     * The author names a point in a surface's own coordinates, which is the only frame they have
     * reason to think in. Turning that into a point in the window happens here, off the same
     * surface shell every mouse event's payload is divided by, so "the centre of this button"
     * measured by `widget.getMeasuredRect` and the point the cursor lands on are the same place.
     *
     * `surfaceId` is the surface the point belongs to; `null` means the active one. A point on a
     * surface that is not currently laid out has nowhere to be, and reports `failed` rather than
     * being guessed at against a different surface's scale.
     */
    pointer: {
        moveTo: (
            surfaceId: string | null,
            point: BlueprintVector2D,
            options?: BlueprintPointerMoveOptions,
        ) => Promise<BlueprintPointerMoveResult>;
        /**
         * The same act aimed at a widget's centre, measured rather than computed from the document.
         *
         * A method of its own rather than something a caller assembles out of `getMeasuredRect` and
         * `moveTo`, because the two halves have to agree about which surface the widget turned out
         * to be painted on. A component instance renders its contents wherever it was placed, so
         * the answer is not always the surface the element was authored under, and a caller
         * stitching the halves together would have to know that to get it right.
         */
        moveToElementCenter: (
            elementId: string,
            options?: BlueprintPointerMoveOptions,
        ) => Promise<BlueprintPointerMoveResult>;
    };
    /**
     * Carrying a playthrough between two editions of one title, for the Export/Import Progress
     * nodes.
     *
     * The host does not decide where the document is: it hands the act to whatever the shell
     * supplied, and the shell's own process resolves the file from the build's progress key. What
     * this side states is what the playthrough holds, never where it goes.
     *
     * `import` answers with a scene id rather than going anywhere with it. The node deliberately
     * does not jump - `Start Game` is what starts a story, and an author's graph usually has
     * something to do first.
     */
    progress: {
        export: () => Promise<{ outcome: "written" | "failed"; error: string }>;
        import: () => Promise<GameProgressImportOutcome>;
    };
    /**
     * What the shell can promise about the data it writes, for the `Check Storage Durability` node.
     *
     * A fact about where the game is running, not about the playthrough: a packaged desktop game
     * keeps files nothing reclaims, a web export holds whatever grant the browser gave it. Stated,
     * never acted on - what a player is told about it belongs to the title.
     */
    storage: {
        durability: () => Promise<GameStorageDurability>;
    };
    devtools: {
        log: (level: string, message: string) => void;
    };
};

/**
 * Read the four volume preferences off whatever preference reader the host supplied.
 *
 * Still four, and still only four: they are aliases onto the three seeded buses plus master, which
 * is all `Preference` can express (its value type forbids a nested map). Everything the author
 * invented is reached through the bus mixer instead - see `sound.getTrackVolume`.
 *
 * Every read is guarded because `onGetGamePreference` is backed by `requireLiveGame`, which throws
 * when no game is running - and a video widget rendering on a title screen before the story boots
 * must get a number, not an exception. A missing value reads as unity, not silence.
 */
function readMixPreferences(
    onGetGamePreference: ((key: BlueprintGamePreferenceKey) => BlueprintGamePreferenceValue) | undefined,
): AudioMixPreferences {
    if (!onGetGamePreference) {
        return {};
    }
    const read = (key: BlueprintGamePreferenceKey): number | null => {
        try {
            const value = onGetGamePreference(key);
            return typeof value === "number" ? value : null;
        } catch {
            return null;
        }
    };
    return {
        globalVolume: read("globalVolume"),
        bgmVolume: read("bgmVolume"),
        soundVolume: read("soundVolume"),
        voiceVolume: read("voiceVolume"),
    };
}

/** What Play Page Music and Stop Page Music ask of the page their graph runs on. */
export type BlueprintPageMusicRequest =
    | {
        kind: "play";
        assetId: string;
        /** Absent or null: the Music track. */
        audioTrackId?: string | null;
        /** 0..1; absent is 1. */
        volume?: number;
        /** Absent: the track's own loop default. */
        loop?: boolean;
        /** How it comes in, and how it leaves when it hands over. Milliseconds. */
        fadeMs?: number;
    }
    | {
        kind: "stop";
        /** How the music playing leaves. Absent: with its own fade. Milliseconds. */
        fadeMs?: number;
    };

export type BlueprintSoundPlayInput = {
    assetId: string;
    /**
     * Project audio track (`ProjectAudioTrack.id`), which **is** the engine bus this clip is routed
     * into, and whose own gain is applied live by the gain graph rather than folded in here. It also
     * supplies the loop default below. Absent resolves to the seeded SFX bus, which is what an
     * unqualified "play this clip" has always meant.
     */
    audioTrackId?: string | null;
    /** Author override; absent means the track's own default. */
    loop?: boolean | null;
    /** Author override, 0..1 as authored; absent means unity. Never pre-multiplied by a bus gain. */
    volume?: number | null;
    /** Fade-in in milliseconds; absent means a hard start (a fade belongs to the moment). */
    fadeInMs?: number | null;
};

/**
 * Localization payload of the running game as exposed to blueprint nodes.
 * Hosts pass the full bundle (locales + translation tables + named keys) so
 * text-resolution nodes (Get Text / Has Text) can look translations up; a
 * bare config (no tables) still satisfies the language-management nodes.
 */
export type GameLocalizationConfigSnapshot = Pick<GameLocalizationBundle, "sourceLocale" | "locales">
    & Partial<Pick<GameLocalizationBundle, "tables" | "keys" | "scenes">>;

export type CreateBlueprintHostApiRuntimeOptions = {
    document: UIDocument;
    scope: ScopeStoreBridge;
    activeSurfaceId: string;
    runtimeScopeId?: string;
    pageProps?: Record<string, unknown>;
    frameParams?: Record<string, unknown>;
    onFrameEmit?: (eventName: string, data: unknown) => Promise<void> | void;
    onStartStory?: (
        request: DevModeStartStoryRequest,
        options?: { inheritSavedGame?: unknown },
    ) => Promise<void> | void;
    onIsInGame?: () => boolean;
    onIsGameOverlay?: () => boolean;
    onQuitGame?: (surfaceId: string) => Promise<void> | void;
    onWriteSave?: (id: string, metadata: unknown, screenshot?: boolean) => Promise<void> | void;
    /** Resolves false when the save was not applied. A throw stays a throw: that is a caller mistake. */
    onLoadSave?: (id: string) => Promise<boolean> | boolean;
    onDeleteSave?: (id: string) => Promise<void> | void;
    onListSaveIds?: () => Promise<string[]> | string[];
    onGetSaveMetadata?: (id: string) => Promise<unknown> | unknown;
    onGetSaveTimes?: (id: string) => Promise<SaveRecordTimes | null> | SaveRecordTimes | null;
    onGetSaveLine?: (id: string) => Promise<SaveRecordLine | null> | SaveRecordLine | null;
    onGetSaveStory?: (id: string) => Promise<SaveRecordStory | null> | SaveRecordStory | null;
    onCaptureRun?: () => unknown | null;
    onReadSaveGame?: (id: string) => Promise<unknown | null> | unknown | null;
    onGetSavePlaytime?: (id: string) => Promise<SaveRecordPlaytime | null> | SaveRecordPlaytime | null;
    onGetPlaytime?: () => number;
    onGetTotalPlaytime?: () => number;
    onGetSavePreview?: (id: string) => Promise<BlueprintImageAsset | null> | BlueprintImageAsset | null;
    onWriteAutoSave?: () => Promise<void> | void;
    onListAutoSaves?: () => Promise<AutoSaveEntry[]> | AutoSaveEntry[];
    onGetHistory?: () => Promise<BlueprintGameHistoryEntry[]> | BlueprintGameHistoryEntry[];
    onGetFuture?: () => Promise<BlueprintGameHistoryEntry[]> | BlueprintGameHistoryEntry[];
    onRestoreHistory?: (id?: string) => Promise<void> | void;
    onRedoHistory?: () => Promise<void> | void;
    onCanUndoHistory?: () => boolean;
    onCanRedoHistory?: () => boolean;
    onGetNametag?: () => string | null;
    onGetSpeakerAvatar?: () => BlueprintImageAsset | null;
    /** Optional override; without it the speaker colour comes from the mirrored dialog state key. */
    onGetSpeakerColor?: () => unknown;
    /**
     * Optional override; without it `getCharacter` looks the id up in the character table mirrored
     * into global state. Left unset by every real host - the mirror is the whole point, since it
     * reaches Game UI slot surfaces without each of them wiring a callback.
     */
    onGetCharacter?: (characterId: string) => unknown;
    onGetNotifications?: () => BlueprintGameNotification[];
    /**
     * Posts into the running game's notification stream, with the duration in milliseconds
     * (undefined for the engine's default). Absent where no game can run - an interface previewed
     * in Studio - and `Post Notification` then says it needs a running game.
     */
    onPostNotification?: (message: string, durationMs?: number) => void;
    onGetChoiceCount?: () => number;
    onIsNvlMode?: () => boolean;
    onIsCurrentTextRead?: () => boolean;
    /** Per-id read check. Absent without a tracker (story preview); reads as false. */
    onIsTextRead?: (textId: string) => boolean;
    onClearTextRead?: () => Promise<void> | void;
    /**
     * The visited record (see `runtime/game/storyVisited`). Absent when no story is running - a
     * settings page or a main menu opened before the first game reads everything as "not visited",
     * which is the correct answer there rather than an error.
     */
    onIsSceneVisited?: (sceneId: string) => boolean;
    onIsOptionPicked?: (optionId: string) => boolean;
    onClearVisited?: () => void;
    /**
     * One saved variable of the running playthrough. Absent wherever there is no playthrough to
     * read - a title screen, a page previewed in the editor - and the bridge answers `found: false`
     * there rather than inventing a value.
     */
    onGetSavedVariable?: (variableId: string) => { value: unknown; found: boolean };
    /**
     * Write one saved variable of the running playthrough. Absent wherever there is no playthrough
     * to write into, and the bridge refuses out loud there rather than dropping the write.
     */
    onSetSavedVariable?: (variableId: string, value: unknown) => void;
    /**
     * The endings record, in project persistence. Absent only where there is no runtime store at
     * all (a Page previewed inside the editor), where every ending reads as not reached and the two
     * wipes are no-ops - which is what lets an endings screen lay out in the preview.
     */
    onIsEndingReached?: (endingId: string) => boolean;
    /**
     * Which DLC are installed beside this build. Absent where nothing can say - the editor preview,
     * a host that carries no layers - and every DLC then reads as not installed.
     */
    onIsDlcInstalled?: (dlcId: string) => boolean;
    onListEndings?: (storyId: string) => BlueprintStoryEnding[];
    onClearEndingState?: (endingId: string) => Promise<void> | void;
    onClearEndings?: () => Promise<void> | void;
    onSelectChoice?: (index: number) => Promise<void> | void;
    onNext?: () => Promise<void> | void;
    onSkip?: () => Promise<void> | void;
    onShowDialog?: () => Promise<void> | void;
    onHideDialog?: () => Promise<void> | void;
    onToggleDialogDisplay?: () => Promise<void> | void;
    onSetSentenceSpeed?: (cps: number) => Promise<void> | void;
    onGetGamePreference?: (key: BlueprintGamePreferenceKey) => BlueprintGamePreferenceValue;
    onSetGamePreference?: (key: BlueprintGamePreferenceKey, value: BlueprintGamePreferenceValue) => Promise<void> | void;
    /**
     * Sound transport, backed by the engine's audio path. Absent in environments
     * with no running game (the editor preview), where the sound nodes degrade
     * to a warned no-op rather than throwing - a Page previewed in Studio should
     * still lay out, just silently.
     */
    onPlaySound?: (input: BlueprintSoundPlayInput) => Promise<BlueprintSoundHandle | null> | BlueprintSoundHandle | null;
    onStopSound?: (handle: BlueprintSoundHandle | null, fadeMs: number) => Promise<void> | void;
    onPauseSound?: (handle: BlueprintSoundHandle) => Promise<void> | void;
    onResumeSound?: (handle: BlueprintSoundHandle) => Promise<void> | void;
    onSetSoundVolume?: (handle: BlueprintSoundHandle, volume: number, fadeMs: number) => Promise<void> | void;
    onSeekSound?: (handle: BlueprintSoundHandle, timeMs: number) => Promise<void> | void;
    onIsSoundPlaying?: (handle: BlueprintSoundHandle) => boolean;
    /**
     * Page music, set from a graph. `runtimeScopeId` names the page (or layer) the graph runs on,
     * which is the one whose music changes. Answers false when a game holds the screen and the
     * request changed nothing. Absent where no pages are drawn (the editor preview, a story
     * preview), where the nodes do nothing.
     */
    onSetPageMusic?: (runtimeScopeId: string, request: BlueprintPageMusicRequest) => boolean;
    /**
     * Per-bus volume, backed by the engine's mixer. Absent in an environment with no running game,
     * where `Get Track Volume` reads unity and `Set Track Volume` is a no-op - the same degradation
     * the rest of this family takes.
     */
    onGetTrackVolume?: (trackId: string) => number;
    onSetTrackVolume?: (trackId: string, volume: number) => Promise<void> | void;
    /**
     * The project's audio tracks (from the bundle). Absent falls back to the built-ins, so a host
     * assembled from a bundle that predates tracks resolves exactly as it did before they existed.
     */
    audioTracks?: readonly ProjectAudioTrack[];
    /**
     * Subscribe to the player's preference changes. Backs `sound.subscribeMixerChanges`; hosts with
     * no running game (the editor preview) leave it unset and the subscription is a no-op.
     */
    onSubscribeGamePreferences?: (listener: () => void) => () => void;
    /**
     * The player picked a language. Storing it is part of what the host does with that.
     *
     * A language change is only a setting when nothing is running: mid-playthrough it invalidates
     * the rendered text, the backlog, the sentence being typed, the voice playing under it and the
     * preloaded scene. What a project does about that is the project's decision - restart and come
     * back, restart and start over, or keep the choice for the next launch - and the last of those
     * means the language must NOT reach this session's store, which is why the write comes here
     * with everything else. A host with no game to be inconsistent with leaves it unset and the
     * bridge stores the language itself.
     */
    onLocaleChanged?: (code: string) => Promise<void> | void;
    emit: (event: BlueprintDebugEvent) => void;
    onOpenSurface: (surfaceId: string, props?: Record<string, unknown>) => void | Promise<void>;
    /**
     * Open a page in place of the one on top of the stack. Hosts without a page stack leave it unset,
     * and the page is simply opened - there is no history for the replaced page to stay in.
     */
    onReplaceSurface?: (surfaceId: string, props?: Record<string, unknown>) => void | Promise<void>;
    onPageBack: () => void | Promise<void>;
    /** Empty the page stack down to its root. Hosts without a page stack leave it unset. */
    onClearPages?: () => void | Promise<void>;
    /** Dismiss pages opened over a running game; a no-op when no game is running. */
    onClearGameOverlay?: () => void | Promise<void>;
    onQuitApplication?: () => void | Promise<void>;
    /** Hosts without a real application window (story preview) leave these unset. */
    onGetFullscreen?: () => boolean | Promise<boolean>;
    onSetFullscreen?: (fullscreen: boolean) => void | Promise<void>;
    /**
     * The window sizes worth offering, measured by the shell. See
     * `GameAppHost.getWindowScaleOptions`; the empty list is what a configuration screen draws
     * nothing from, rather than drawing a control that cannot work.
     */
    onGetWindowScaleOptions?: () => number[] | Promise<number[]>;
    onGetWindowScale?: () => number | Promise<number>;
    onSetWindowScale?: (scale: number) => void | Promise<void>;
    onGetWindowSize?: () => { width: number; height: number } | Promise<{ width: number; height: number }>;
    onSetWindowSize?: (width: number, height: number) => void | Promise<void>;
    /**
     * The layer stack composited over the page lane.
     *
     * Absent in every host with nothing to stack onto - the editor preview and the workspace story
     * preview both render one surface and no composite - where the whole family degrades to a warned
     * no-op the way the sound family does, rather than throwing. `Show Layer` is the exception: it
     * has to hand back a handle, so with no host it fails loudly instead of returning one that names
     * nothing.
     *
     * `ownerScopeId` is filled in here rather than by the caller: it is this bundle's own
     * `runtimeScopeId`, which is exactly the scope whose closing has to take the layer with it.
     */
    onShowLayer?: (request: BlueprintLayerShowRequest) => string;
    onHideLayer?: (handle: string) => Promise<void> | void;
    onHideLayerGroup?: (group: string) => Promise<void> | void;
    onWaitLayer?: (handle: string) => Promise<unknown>;
    /** Closes the layer whose runtime scope this is. False when this surface is not a layer. */
    onCloseOwnLayer?: (runtimeScopeId: string, result: unknown) => boolean;
    onIsLayerMounted?: (handle: string) => boolean;
    onWidgetPatch: (elementId: string, patch: DevModeWidgetRuntimePatch) => void;
    /**
     * Everything written over the authored record for this runtime scope, by anyone, read live.
     *
     * The host keeps the patches its drawings are painted from; this is that table for this scope,
     * and `onWidgetPatch` has to have laid a write into it (by {@link mergeWidgetPatch})
     * before it returns. Given this, the host API keeps no copy of its own, and every widget read
     * and every "did this change?" guard answers from what is on screen.
     *
     * A copy was what this used to be, taken when the host API was built, and it went wrong twice.
     * A drawing outlives the host API that paints it - the Game UI dialog box is rebuilt whenever
     * the gap between two lines outlives the engine's replacement grace - and a rebuild that started
     * empty skipped exactly the writes that put an element *back* to what the author wrote: the
     * previous speaker's avatar stayed on a narration line. Seeding the copy fixed that one and not
     * the general case, which is two host APIs on one scope at once. Neither saw the other's writes,
     * so a graph run from one read whatever the scope had shown when that one was built - a key
     * press asking "is the viewer open?" was told no while the viewer was plainly on screen,
     * because the click that opened it ran on the other. A graph still running on a host API that
     * has since been rebuilt (a `Delay` loop across a story start) is the same case.
     *
     * Absent where nothing else paints the scope - the editor's own preview, a test - and the host
     * API then keeps its own table, merged the same way.
     */
    readWidgetPatches?: () => Readonly<Record<string, DevModeWidgetRuntimePatch>> | undefined;
    /**
     * A write changed a widget, so it flushes. `elementId` is the element the listening heads name;
     * `address` is the drawing the write landed on, which the widget's own graph runs in.
     */
    onElementFlush?: (elementId: string, payload: BlueprintElementFlushPayload, address: string) => Promise<void> | void;
    widgetRuntimeStore: WidgetRuntimeStateStore;
    /** Component definition graphs should pass a component-scoped document so Element Host API stays local. */
    componentDefinitionMode?: boolean;
    /** Game localization setup (from the bundle); absent when the project has none. */
    localizationConfig?: GameLocalizationConfigSnapshot | null;
    /** Voice setup of the running game (dub languages), or null when the project has none. */
    voiceConfig?: { voicedLocales: VoiceLocaleEntry[] } | null;
    /** Plays one voice unit in the current dub language; absent outside a game runtime. */
    onPlayVoice?: (unitId: string) => Promise<boolean>;
    /**
     * Plays one choice option's take, holding the "is this option already speaking" bookkeeping the
     * menu needs; absent outside a game runtime.
     */
    onPlayChoiceVoice?: (unitId: string, options: { interruptOthers: boolean }) => Promise<boolean>;
    /**
     * Issues one Fetch node request, in a main process.
     *
     * Absent in every environment with nowhere to send it - the editor preview, and the story
     * preview. There the node reports a `networkError` saying so rather than throwing, matching how
     * the sound family degrades: a Page previewed in Studio should still lay out.
     *
     * The web export supplies one backed by the browser's own `fetch`, which is the one shell where
     * there is no main process to reach and no project network policy to enforce.
     */
    onNetworkFetch?: (request: BlueprintNetworkFetchRequest) => Promise<BlueprintNetworkFetchResult>;
    onMovePointer?: (request: BlueprintPointerMoveRequest) => Promise<BlueprintPointerMoveResult>;
    /**
     * Opens one web address in the player's browser, in a process that can check it.
     *
     * Absent in every environment with nowhere to send it - the editor preview, and the story
     * preview. There the node reports a `failed` result saying so rather than throwing, the same
     * degradation the Fetch node takes: a Page previewed in Studio should still lay out.
     */
    onOpenExternal?: (request: BlueprintOpenExternalRequest) => Promise<BlueprintOpenExternalResult>;
    /**
     * Captures the frame and writes it, in a process that owns both a window and a filesystem.
     *
     * Absent wherever neither exists - the web export, the editor preview, the story preview - and
     * the node then leaves by `Failed` saying the platform has none, the same degradation Open Link
     * takes. Nothing here names a directory: see `@shared/types/blueprint/screenshot`.
     */
    onSaveScreenshot?: () => Promise<BlueprintScreenshotResult>;
    /** Opens the folder those go in. Absent alongside {@link onSaveScreenshot}, for its reasons. */
    onOpenScreenshotsFolder?: () => Promise<BlueprintOpenScreenshotsResult>;
    /**
     * Whether the shell's window has the player's attention.
     *
     * Absent where there is no window of the shell's own to ask about (the story preview), and the
     * bridge then answers `true` - a panel inside Studio is being looked at whenever it is drawn,
     * and a game that believed itself backgrounded forever would silence itself forever.
     */
    onIsWindowFocused?: () => Promise<boolean> | boolean;
    /**
     * How much of the game's own output is currently getting through, 0..1.
     *
     * One number, and it is not a preference: it is the host's output gate, which the
     * mute-when-unfocused preference closes and opens (see `focusMute`). It exists on this API for
     * one consumer - {@link BlueprintHostApi.sound.resolveElementVolume}, which is how a `<video>`
     * element's volume is computed. That element sits outside the engine's audio graph, so the gain
     * every other sound gets from a gain node has to be multiplied in by hand here.
     *
     * Absent means "nothing is gating", which is 1.
     */
    onGetAudioOutputGain?: () => number;
    /**
     * Writes this playthrough into the title's progress document, in a process that owns a
     * filesystem. Absent in every environment with nowhere to send it - the editor preview and the
     * story preview - where the node reports a failure saying so rather than throwing, the same
     * degradation the Fetch and Open Link nodes take.
     */
    onExportProgress?: () => Promise<{ outcome: "written" | "failed"; error: string }>;
    /** Reads it back, and applies what it holds to the running game. Absent for the same reasons. */
    onImportProgress?: () => Promise<GameProgressImportOutcome>;
    /**
     * What the shell running this graph can promise about the data it writes.
     *
     * Absent in every environment that writes nowhere real - the editor preview and the story
     * preview - where the node leaves by `Unknown`, which is what "this cannot be answered here"
     * already means.
     */
    onStorageDurability?: () => Promise<GameStorageDurability>;
};

/**
 * The element record behind a widget address.
 *
 * Takes an address rather than an element id because that is what every caller has: a running graph
 * addresses a *drawing* (see `widgetAddress.ts`), and the document knows only elements. Splitting
 * here rather than in each of the thirty-odd host API methods keeps the two ideas apart at exactly
 * one seam - past this point everything is talking about the document, where drawings do not exist.
 */
function readDocumentElement(document: UIDocument, address: string): UIElement | undefined {
    const elementId = readUIWidgetAddressElementId(address);
    const element = document.elements[elementId];
    if (element) {
        return element;
    }
    for (const component of document.components ?? []) {
        const componentElement = component.elements[elementId];
        if (componentElement) {
            return componentElement;
        }
    }
    return undefined;
}

function requireDocumentElement(document: UIDocument, elementId: string): UIElement {
    const element = readDocumentElement(document, elementId);
    if (!element) {
        throw new Error(translate("blueprint.runtimeError.elementNotFound"));
    }
    return element;
}

/** A widget as an author knows it, for an error: its own name, never its id. */
function elementLabel(element: UIElement): string {
    return element.name?.trim() || translate("blueprint.runtimeError.unnamedWidget");
}

/** The error for a widget that is not of the type a call needs, naming both in the author's terms. */
function widgetWrongKind(element: UIElement, expectedType: string): Error {
    return new Error(translate("blueprint.runtimeError.widgetWrongKind", {
        element: elementLabel(element),
        kind: widgetKindName(expectedType),
    }));
}

function readPatchedDocumentElement(
    document: UIDocument,
    runtimePatches: WidgetPatchReader | undefined,
    elementId: string,
): UIElement | undefined {
    const element = readDocumentElement(document, elementId);
    const layoutPatch = runtimePatches?.get(elementId)?.layout;
    if (!element || !layoutPatch) {
        return element;
    }
    return {
        ...element,
        layout: {
            ...element.layout,
            ...layoutPatch,
        },
    };
}

function readPatchedElementLayout(
    document: UIDocument,
    runtimePatches: WidgetPatchReader | undefined,
    elementId: string,
): UIElement["layout"] {
    const element = requireDocumentElement(document, elementId);
    return {
        ...element.layout,
        ...(runtimePatches?.get(elementId)?.layout ?? {}),
    };
}

function readDisplayableSurfaceTopLeft(
    document: UIDocument,
    runtimePatches: WidgetPatchReader | undefined,
    elementId: string,
): { x: number; y: number } {
    requireDocumentElement(document, elementId);
    return getElementSurfaceTopLeftEx(id => readPatchedDocumentElement(document, runtimePatches, id), elementId);
}

function readDisplayableParentSurfaceTopLeft(
    document: UIDocument,
    runtimePatches: WidgetPatchReader | undefined,
    elementId: string,
): { x: number; y: number } {
    const element = requireDocumentElement(document, elementId);
    if (!element.parentId) {
        return { x: 0, y: 0 };
    }
    return getElementSurfaceTopLeftEx(id => readPatchedDocumentElement(document, runtimePatches, id), element.parentId);
}

function assertAppearanceVariantId(document: UIDocument, elementId: string, variantId: string | null): void {
    const el = requireDocumentElement(document, elementId);
    if (!isAppearanceCapableElementType(el.type)) {
        throw new Error(translate("blueprint.runtimeError.noVariants", { element: elementLabel(el) }));
    }
    if (variantId === null) {
        return;
    }
    const rawAppearance = (el.props as Record<string, unknown> | undefined)?.appearance;
    if (!rawAppearance || typeof rawAppearance !== "object") {
        throw new Error(translate("blueprint.runtimeError.noVariants", { element: elementLabel(el) }));
    }
    const variants = (rawAppearance as { variants?: { id: string }[] }).variants;
    if (!Array.isArray(variants) || variants.length === 0) {
        throw new Error(translate("blueprint.runtimeError.noVariants", { element: elementLabel(el) }));
    }
    if (!variants.some(v => v.id === variantId)) {
        throw new Error(translate("blueprint.runtimeError.unknownVariant", { element: elementLabel(el) }));
    }
}

function readAppearanceModel(document: UIDocument, elementId: string): AppearanceModel | null {
    const raw = (readDocumentElement(document, elementId)?.props as Record<string, unknown> | undefined)?.appearance;
    if (!raw || typeof raw !== "object") {
        return null;
    }
    const model = raw as AppearanceModel;
    return Array.isArray(model.variants) ? model : null;
}

function resolveVariantForSetVariant(model: AppearanceModel | null, variantId: string | null): AppearanceVariant | null {
    if (!model || model.variants.length === 0) {
        return null;
    }
    if (variantId) {
        return model.variants.find(variant => variant.id === variantId) ?? null;
    }
    return model.variants.find(variant => variant.id === model.defaultVariantId) ?? model.variants[0] ?? null;
}

function transitionWaitMs(transition: AppearanceFieldTransition | null | undefined): number {
    if (!transition) {
        return 0;
    }
    const delay = Math.max(0, transition.delayMs ?? 0);
    if (transition.type === "tween") {
        return delay + Math.max(0, transition.durationMs);
    }
    return delay + 300;
}

function displayableMotionWaitMs(transition: UIDisplayableMotionTransition | null | undefined): number {
    if (!transition) {
        return 0;
    }
    const delay = Math.max(0, transition.delayMs ?? 0);
    if (transition.type === "tween") {
        return delay + Math.max(0, transition.durationMs);
    }
    return delay + 300;
}

function hasExplicitDisplayableMotionKeyframes(target: UIDisplayableMotionTarget): boolean {
    return Object.values(target).some(value => Array.isArray(value));
}

function waitForDisplayableMotionStartFrame(): Promise<void> {
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
        return Promise.resolve();
    }
    return new Promise(resolve => {
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => resolve());
        });
    });
}

function variantWaitMs(variant: AppearanceVariant | null): number {
    if (!variant) {
        return 0;
    }
    return Math.max(0, ...variant.propertyGroups.map(group => transitionWaitMs(group.transition)));
}

function variantTransitionForKey(variant: AppearanceVariant | null, key: string): AppearanceFieldTransition | null {
    return variant?.propertyGroups.find(group => group.key === key)?.transition ?? null;
}

function toDisplayableTransition(transition: AppearanceFieldTransition): UIDisplayableMotionTransition {
    return transition.type === "spring"
        ? {
              type: "spring",
              delayMs: transition.delayMs,
              stiffness: transition.stiffness,
              damping: transition.damping,
              mass: transition.mass,
          }
        : {
              type: "tween",
              durationMs: transition.durationMs,
              delayMs: transition.delayMs,
              easing: transition.easing,
          };
}

function sleepMs(durationMs: number): Promise<void> {
    const waitMs = Math.max(0, durationMs);
    return waitMs > 0 ? new Promise(resolve => setTimeout(resolve, waitMs)) : Promise.resolve();
}

function assertTextElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    // Text specialisations included: they store the same props, so every text call reads and
    // writes the same fields on them.
    if (!isWidgetTypeOf(el.type, "nl.text")) {
        throw widgetWrongKind(el, "nl.text");
    }
    return el;
}

function assertSliderElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (el.type !== "nl.slider") {
        throw widgetWrongKind(el, "nl.slider");
    }
    return el;
}

function assertSwitchElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (el.type !== "nl.switch") {
        throw widgetWrongKind(el, "nl.switch");
    }
    return el;
}

function assertTextInputElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (el.type !== "nl.textInput") {
        throw widgetWrongKind(el, "nl.textInput");
    }
    return el;
}

function assertListElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (!isListLikeWidgetType(el.type)) {
        throw widgetWrongKind(el, "nl.list");
    }
    return el;
}

function assertButtonElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (el.type !== "nl.button") {
        throw widgetWrongKind(el, "nl.button");
    }
    return el;
}

function assertContainerElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (el.type !== "nl.container") {
        throw widgetWrongKind(el, "nl.container");
    }
    return el;
}

function assertImageElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (el.type !== "nl.image") {
        throw widgetWrongKind(el, "nl.image");
    }
    return el;
}

function assertVideoElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (el.type !== UI_VIDEO_ELEMENT_TYPE) {
        throw widgetWrongKind(el, UI_VIDEO_ELEMENT_TYPE);
    }
    return el;
}

function assertFrameElement(document: UIDocument, elementId: string) {
    const el = requireDocumentElement(document, elementId);
    if (el.type !== "nl.frame") {
        throw widgetWrongKind(el, "nl.frame");
    }
    return el;
}

function cloneJson<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T;
}

function jsonEquals(a: unknown, b: unknown): boolean {
    try {
        return JSON.stringify(a) === JSON.stringify(b);
    } catch {
        return a === b;
    }
}

/**
 * An element as one drawing of it currently is: the authored record under this drawing's overrides.
 *
 * Every widget reader takes the override map for this reason. Reading the record alone answers what
 * the author saved, which stopped being the answer the moment a graph wrote anything - and made
 * every "did this actually change?" guard compare against the wrong value. Every prop write starts
 * from it too (`changeWidgetProps`), for the same reason one step later.
 *
 * One key deep, as the drawing lays a patch over the record - see `DevModeWidgetRuntimePatch.props`.
 */
function withWidgetPropOverride(
    element: UIElement,
    overrides: WidgetPatchReader,
    address: string,
): UIElement {
    const props = overrides.get(address)?.props;
    return props ? { ...element, props: { ...(element.props ?? {}), ...props } } : element;
}

/**
 * Whether a drawing's words on `prop` were written at run time: its patch holds the prop. Such words
 * are shown as written, ahead of a key, a translation and a binding (`withUITextRuntimeWords`).
 */
function wordsWrittenAt(overrides: WidgetPatchReader, address: string, prop: string): boolean {
    const props = overrides.get(address)?.props;
    return props !== undefined && Object.prototype.hasOwnProperty.call(props, prop);
}

/** What a drawing shows on its text site, given the words it holds; see the host API's `wordsOnScreen`. */
type WordsOnScreen = (address: string, drawn: UIElement, held: string) => string;

function readTextProperties(
    document: UIDocument,
    overrides: WidgetPatchReader,
    address: string,
    wordsOnScreen?: WordsOnScreen,
): BlueprintTextProperties {
    const el = withWidgetPropOverride(assertTextElement(document, address), overrides, address);
    const p = getTextProps(el);
    return {
        text: wordsOnScreen ? wordsOnScreen(address, el, p.text) : p.text,
        fontAssetId: p.fontAssetId,
        fontSize: p.fontSize,
        fontWeight: p.fontWeight,
        color: p.color,
        textAlign: p.textAlign,
        textVerticalAlign: p.textVerticalAlign,
        lineHeight: p.lineHeight,
        textWrapMode: p.textWrapMode,
        effects: cloneJson(p.effects),
    };
}

function readAuthoredSliderProperties(document: UIDocument, elementId: string): UISliderWidgetProps {
    const el = assertSliderElement(document, elementId);
    return getSliderProps(el);
}

function readListItemsFallback(
    document: UIDocument,
    scope: ScopeStoreBridge,
    stateScopeId: string,
    pageProps: Readonly<Record<string, unknown>>,
    elementId: string,
): unknown[] {
    const el = assertListElement(document, elementId);
    const props = getListProps(el);
    const bound = resolveListItemsBindingArray(props.itemsBinding, {
        surfaceState: { get: key => scope.getSurfaceStore(stateScopeId).get(key) },
        globalState: { get: key => scope.globalGet(key) },
        pageProps,
    });
    if (bound) {
        return cloneJson(bound);
    }
    if (props.items.length > 0) {
        return cloneJson(props.items);
    }
    // Placeholder rows in the declared shape, so a graph reading a list nobody has written to sees
    // the fields it will see once there is content instead of a bag with an `index` in it.
    const struct = resolveUIStruct(document, props.itemStructId);
    return Array.from({ length: props.placeholderCount }, () => makeDefaultStructItem(struct));
}

function readListProperties(
    document: UIDocument,
    scope: ScopeStoreBridge,
    widgetRuntimeStore: WidgetRuntimeStateStore,
    runtimeScopeId: string | undefined,
    activeSurfaceId: string,
    stateScopeId: string,
    pageProps: Readonly<Record<string, unknown>>,
    elementId: string,
): BlueprintListProperties {
    assertListElement(document, elementId);
    const scopedKey = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
    const items = widgetRuntimeStore.getListItems(scopedKey)
        ?? readListItemsFallback(document, scope, stateScopeId, pageProps, elementId);
    const selectedIndex = widgetRuntimeStore.getListSelectedIndex(scopedKey) ??
        getListProps(requireDocumentElement(document, elementId)).selectedIndex;
    return {
        items,
        selectedIndex,
        scroll: widgetRuntimeStore.getListScrollMetrics(scopedKey),
        struct: resolveUIStruct(
            document,
            getListProps(requireDocumentElement(document, elementId)).itemStructId,
        ),
    };
}

function readAuthoredTextInputProperties(document: UIDocument, elementId: string): UITextInputWidgetProps {
    const el = assertTextInputElement(document, elementId);
    return normalizeTextInputProps(el.props);
}

function readTextInputProperties(
    document: UIDocument,
    widgetRuntimeStore: WidgetRuntimeStateStore,
    runtimeScopeId: string | undefined,
    activeSurfaceId: string,
    elementId: string,
): BlueprintTextInputProperties {
    const authored = readAuthoredTextInputProperties(document, elementId);
    const scopedKey = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
    return widgetRuntimeStore.getTextInputProperties(scopedKey) ?? resolveTextInputRuntimeValue(authored);
}

function readSliderProperties(
    document: UIDocument,
    widgetRuntimeStore: WidgetRuntimeStateStore,
    runtimeScopeId: string | undefined,
    activeSurfaceId: string,
    elementId: string,
): BlueprintSliderProperties {
    const authored = readAuthoredSliderProperties(document, elementId);
    const scopedKey = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
    return widgetRuntimeStore.getSliderProperties(scopedKey) ?? resolveSliderRuntimeValue(authored);
}

function readAuthoredSwitchProperties(document: UIDocument, elementId: string): UISwitchWidgetProps {
    const el = assertSwitchElement(document, elementId);
    return normalizeSwitchProps(el.props);
}

function readSwitchProperties(
    document: UIDocument,
    widgetRuntimeStore: WidgetRuntimeStateStore,
    runtimeScopeId: string | undefined,
    activeSurfaceId: string,
    elementId: string,
): BlueprintSwitchProperties {
    const authored = readAuthoredSwitchProperties(document, elementId);
    const scopedKey = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
    return widgetRuntimeStore.getSwitchProperties(scopedKey) ?? resolveSwitchRuntimeValue(authored);
}

function readDisplayableProperties(
    document: UIDocument,
    elementId: string,
    runtimePatches?: WidgetPatchReader,
): BlueprintDisplayableProperties {
    const layout = readPatchedElementLayout(document, runtimePatches, elementId);
    const patch = runtimePatches?.get(elementId);
    const position = readDisplayableSurfaceTopLeft(document, runtimePatches, elementId);
    // `position` is already the folded top-left (getElementSurfaceTopLeftEx subtracts a negative
    // extent as it walks the chain), so only the extent still needs its sign taken off. Folding it
    // again here would move the origin twice.
    const bounds = normalizeRectExtent(position.x, position.y, Math.abs(layout.width), Math.abs(layout.height));
    return {
        position,
        offset: { x: 0, y: 0 },
        size: { width: bounds.width, height: bounds.height },
        bounds,
        rotation: layout.rotation ?? 0,
        opacity: layout.opacity ?? 1,
        display: patch?.display ?? true,
        visible: patch?.visible ?? layout.visible !== false,
    };
}

function hasRuntimeOpacityPatch(patch: DevModeWidgetRuntimePatch | undefined): boolean {
    return Boolean(patch?.layout && Object.prototype.hasOwnProperty.call(patch.layout, "opacity"));
}

function normalizeDisplayableOpacity(value: number): number {
    return Math.max(0, Math.min(1, value));
}

function displayableOpacityKeysForElement(
    document: UIDocument,
    elementId: string,
    variantId: string | null,
    signals: SystemInteractionSignals,
): readonly string[] {
    const element = readDocumentElement(document, elementId);
    if (element?.type !== "nl.image") {
        return ["transformOpacity"];
    }
    return resolveImageDisplayableOpacityKeys(element, readAppearanceModel(document, elementId), {
        variantOverrideId: variantId,
        signals,
    });
}

function readAppearanceOpacity(
    document: UIDocument,
    widgetRuntimeStore: WidgetRuntimeStateStore,
    scopedKey: string,
    elementId: string,
    variantId?: string | null,
): number | null {
    const appearance = readAppearanceModel(document, elementId);
    const activeVariantId =
        variantId === undefined ? widgetRuntimeStore.getVariantOverride(scopedKey) ?? null : variantId;
    const signals = widgetRuntimeStore.getSignalsForElement(scopedKey, false) ?? DEFAULT_SYSTEM_INTERACTION_SIGNALS;
    return resolveAppearanceDisplayableOpacity(appearance, {
        variantOverrideId: activeVariantId,
        signals,
        displayableOpacityKeys: displayableOpacityKeysForElement(document, elementId, activeVariantId, signals),
    });
}

/**
 * How strongly an image element draws its picture in one state, which is the part of its fade its
 * Displayable's opacity does not carry (see `resolveImageRectangleLike`). 1 for every other element.
 */
function imageFillStrength(
    document: UIDocument,
    widgetRuntimeStore: WidgetRuntimeStateStore,
    scopedKey: string,
    elementId: string,
    variantId: string | null,
): number {
    const element = readDocumentElement(document, elementId);
    if (element?.type !== "nl.image") {
        return 1;
    }
    const resolved = resolveImageRectangleLike(element, readAppearanceModel(document, elementId), {
        variantOverrideId: variantId,
        signals: widgetRuntimeStore.getSignalsForElement(scopedKey, false) ?? DEFAULT_SYSTEM_INTERACTION_SIGNALS,
    });
    return resolved.fillType === "image" ? resolved.fillOpacity : 1;
}

function variantDisplayableOpacityTransition(
    document: UIDocument,
    elementId: string,
    variant: AppearanceVariant | null,
): AppearanceFieldTransition | null {
    for (const key of displayableOpacityKeysForElement(
        document,
        elementId,
        variant?.id ?? null,
        DEFAULT_SYSTEM_INTERACTION_SIGNALS,
    )) {
        const transition = variantTransitionForKey(variant, key);
        if (transition) {
            return transition;
        }
    }
    return null;
}

function readEffectiveDisplayableProperties(
    document: UIDocument,
    widgetRuntimeStore: WidgetRuntimeStateStore,
    runtimePatches: WidgetPatchReader,
    runtimeScopeId: string | undefined,
    activeSurfaceId: string,
    elementId: string,
): BlueprintDisplayableProperties {
    const patch = runtimePatches.get(elementId);
    const merged = readDisplayableProperties(document, elementId, runtimePatches);
    const scopedKey = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
    const motion = widgetRuntimeStore.getDisplayableMotion(scopedKey);
    const baseTransform = widgetRuntimeStore.getDisplayableBaseTransform(scopedKey);
    // An in-flight motion that animates x/y still reports its target offset (legacy behavior);
    // otherwise the persistent base transform is the effective offset. Persistent offsets no
    // longer live in the motion slot, so reads survive the motion being replaced.
    merged.offset = {
        x: finalDisplayableMotionValue(motion?.target.x) ?? baseTransform.offsetX,
        y: finalDisplayableMotionValue(motion?.target.y) ?? baseTransform.offsetY,
    };
    if (!hasRuntimeOpacityPatch(patch)) {
        const appearanceOpacity = readAppearanceOpacity(document, widgetRuntimeStore, scopedKey, elementId);
        if (appearanceOpacity !== null) {
            merged.opacity = appearanceOpacity;
        }
    }
    return merged;
}

function readVariantId(document: UIDocument, widgetRuntimeStore: WidgetRuntimeStateStore, scopedKey: string, elementId: string): string | null {
    const override = widgetRuntimeStore.getVariantOverride(scopedKey);
    if (override) {
        return override;
    }
    const el = readDocumentElement(document, elementId);
    const appearance = (el?.props as Record<string, unknown> | undefined)?.appearance as
        | { defaultVariantId?: unknown; variants?: Array<{ id?: unknown }> }
        | undefined;
    const defaultVariantId = typeof appearance?.defaultVariantId === "string" ? appearance.defaultVariantId.trim() : "";
    if (defaultVariantId) {
        return defaultVariantId;
    }
    const first = Array.isArray(appearance?.variants) ? appearance.variants[0]?.id : undefined;
    return typeof first === "string" && first.trim() ? first.trim() : null;
}

function readCommonProperties(
    document: UIDocument,
    widgetRuntimeStore: WidgetRuntimeStateStore,
    runtimePatches: WidgetPatchReader,
    scopedKey: string,
    elementId: string,
): BlueprintWidgetCommonProperties {
    const el = requireDocumentElement(document, elementId);
    const patch = runtimePatches.get(elementId);
    const props = (el.props ?? {}) as Record<string, unknown>;
    return {
        visible: patch?.visible ?? el.layout.visible !== false,
        enabled: patch?.enabled ?? !Boolean(props.interactionDisabled),
        variantId: readVariantId(document, widgetRuntimeStore, scopedKey, elementId),
    };
}

function readButtonDefaultCursor(appearance: AppearanceModel | null | undefined, fallback: ButtonCursorValue): ButtonCursorValue {
    if (!isUsableAppearanceModel(appearance)) {
        return fallback;
    }
    const variant =
        appearance.variants.find(v => v.id === appearance.defaultVariantId) ??
        appearance.variants[0];
    const value = variant?.propertyGroups.find(group => group.key === "cursor")?.rows[0]?.value;
    return isButtonCursorValue(value) ? value : fallback;
}

function patchButtonDefaultCursorAppearance(
    appearance: AppearanceModel | null | undefined,
    flat: ReturnType<typeof getButtonProps>,
    cursor: ButtonCursorValue,
): AppearanceModel {
    const model = isUsableAppearanceModel(appearance)
        ? ensureButtonAppearanceHasAllKeys(appearance, flat)
        : createInitialButtonAppearance({ ...flat, cursor });
    const defaultVariantId = model.variants.some(variant => variant.id === model.defaultVariantId)
        ? model.defaultVariantId
        : model.variants[0]?.id;
    if (!defaultVariantId) {
        return model;
    }

    let changed = model !== appearance;
    const variants = model.variants.map(variant => {
        if (variant.id !== defaultVariantId) {
            return variant;
        }
        let foundCursorGroup = false;
        const propertyGroups = variant.propertyGroups.map(group => {
            if (group.key !== "cursor") {
                return group;
            }
            foundCursorGroup = true;
            const firstRow = group.rows[0] ?? { conditions: null, value: cursor };
            if (group.rows[0] && firstRow.value === cursor) {
                return group;
            }
            changed = true;
            return {
                ...group,
                rows: [{ ...firstRow, value: cursor }, ...group.rows.slice(1)],
            };
        });
        if (foundCursorGroup) {
            return { ...variant, propertyGroups };
        }
        changed = true;
        const cursorGroup: AppearancePropertyGroup = {
            key: "cursor",
            rows: [{ conditions: null, value: cursor }],
        };
        return { ...variant, propertyGroups: [...propertyGroups, cursorGroup] };
    });
    return changed ? { ...model, variants } : model;
}

function readButtonProperties(
    document: UIDocument,
    overrides: WidgetPatchReader,
    address: string,
    wordsOnScreen?: WordsOnScreen,
): BlueprintButtonProperties {
    const drawn = withWidgetPropOverride(assertButtonElement(document, address), overrides, address);
    const p = getButtonProps(drawn);
    const fallbackCursor = isButtonCursorValue(p.cursor) ? p.cursor : "auto";
    return {
        label: wordsOnScreen ? wordsOnScreen(address, drawn, p.label) : p.label,
        cursor: readButtonDefaultCursor(p.appearance, fallbackCursor),
    };
}

function readContainerProperties(
    document: UIDocument,
    overrides: WidgetPatchReader,
    address: string,
): BlueprintContainerProperties {
    const el = withWidgetPropOverride(assertContainerElement(document, address), overrides, address);
    return { clipContent: getContainerProps(el).clipContent };
}

function readImageProperties(
    document: UIDocument,
    overrides: WidgetPatchReader,
    address: string,
): BlueprintImageProperties {
    const p = getRectangleLikeProps(withWidgetPropOverride(assertImageElement(document, address), overrides, address));
    const fill = p.imageFill ?? null;
    const assetId = fill?.assetId?.trim() || null;
    return {
        asset: toBlueprintImageAsset(assetId),
        assetId,
        fitMode: fill?.mode ?? "cover",
        cropRect: fill?.cropPlacement ?? { ...DEFAULT_RECTANGLE_CROP_PLACEMENT },
        flipX: p.imageFlipX === true,
        flipY: p.imageFlipY === true,
    };
}

function readFrameProperties(document: UIDocument, elementId: string): BlueprintFrameProperties {
    const p = getFrameProps(assertFrameElement(document, elementId));
    return {
        targetSurfaceId: p.targetSurfaceId,
        params: cloneJson(p.params ?? {}),
    };
}

function readEffectiveFrameProperties(
    document: UIDocument,
    runtimePatches: WidgetPatchReader,
    elementId: string,
): BlueprintFrameProperties {
    const current = readFrameProperties(document, elementId);
    const patch = runtimePatches.get(elementId)?.frame;
    return {
        targetSurfaceId: patch && Object.prototype.hasOwnProperty.call(patch, "targetSurfaceId")
            ? patch.targetSurfaceId ?? null
            : current.targetSurfaceId,
        params: cloneJson(patch?.params ?? current.params),
    };
}

function finiteNumber(raw: unknown, fallback: number): number {
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) ? n : fallback;
}

function normalizeFontAssetId(raw: unknown): string | null {
    if (raw === null) {
        return null;
    }
    const s = String(raw ?? "").trim();
    return s.length > 0 ? s : null;
}

function normalizeString(raw: unknown, fallback: string): string {
    return raw == null ? fallback : String(raw);
}

function toBlueprintVisibleValue(value: unknown): unknown {
    return value === undefined ? null : value;
}

function normalizeBlueprintNametag(value: unknown): string | null {
    if (value == null) {
        return null;
    }
    const text = String(value);
    return text.trim().length > 0 ? text : null;
}

/** One NarraLeaf notification mirrored into the blueprint runtime. */
export type BlueprintGameNotification = {
    id: string;
    message: string;
};

function normalizeBlueprintGameNotifications(value: unknown): BlueprintGameNotification[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const out: BlueprintGameNotification[] = [];
    for (const item of value) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const record = item as Record<string, unknown>;
        out.push({
            id: String(record.id ?? ""),
            message: String(record.message ?? ""),
        });
    }
    return out;
}

/**
 * One of a story's endings, as `Get Endings` hands it to a list widget.
 *
 * Flattened, and carrying its own unlock state, so an item template binds every cell of a row from
 * the row itself. The alternative - a list of ids plus an `Is Ending Reached` per cell - would run a
 * graph per row to learn something the list already knew.
 *
 * `name` is display text and may be empty; `endingId` is the identity, and is the id
 * `Clear Ending State` and the record itself both key on.
 */
export type BlueprintStoryEnding = {
    endingId: string;
    /** The ending's name in the game's language, falling back to the words the row is written with. */
    name: string;
    sceneId: string;
    /**
     * The scene the ending row sits in, so a row can be grouped or captioned without a lookup. In the
     * game's language, like the name.
     */
    sceneName: string;
    isReached: boolean;
};

/**
 * One dialogue/menu backlog entry, mirrored from NarraLeaf's `LiveGame.getHistory()` or
 * `getFuture()` - an entry is the same entry on either side of the play head, so one item template
 * binds both lists.
 *
 * Flattened so a backlog List widget can bind each field directly, and `id` can be fed back into
 * the Restore From History node (NLR `LiveGame.restoreToHistory(token)`), which moves the head to
 * that line in either direction.
 */
export type BlueprintGameHistoryEntry = {
    /** History token; pass to Restore From History to jump the game back to this point. */
    id: string;
    /** "say" for spoken lines, "menu" for a resolved choice. */
    type: "say" | "menu";
    /** Sentence text (say) or the menu prompt (menu); empty string when the source had none. */
    text: string;
    /**
     * Speaker nametag for a say entry, in the game's language as the name plate shows it; null for menu
     * entries or narration.
     */
    character: string | null;
    /**
     * The speaker's dialog avatar, as the project declares it; null for narration, a menu row, and a
     * speaker this build has no character for.
     *
     * The character's own picture rather than the differential they wore on this line. Which
     * differential that was is stage state, and a line already read is off the stage - the engine
     * records who spoke and what they said, and nothing that survives a load records what they were
     * wearing while they said it.
     */
    avatar: BlueprintImageAsset | null;
    /** Resolved voice clip URL for a say entry; null when absent. Not addressable - see `voiceId`. */
    voice: string | null;
    /**
     * The voice unit id this line's take is filed under; null when the line was not voiced through
     * the voice module. This is the replayable handle: feed it to the Play Voice node. `voice` is a
     * URL the player already heard and nothing in the runtime accepts a URL.
     */
    voiceId: string | null;
    /**
     * Whether Play Voice plays this line's take now: the line has a `voiceId` and the dub language in
     * force has a take for it. What a backlog row's replay button shows itself by - a list row reads
     * whether an element is drawn from a boolean field.
     */
    hasVoice: boolean;
    /** Chosen option text for a menu entry; null for say entries or an unresolved menu. */
    selected: string | null;
    /** True while the entry is the line currently being shown (not yet committed). */
    isPending: boolean;
};

function normalizeNullableHistoryString(raw: unknown): string | null {
    if (raw == null) {
        return null;
    }
    const text = String(raw);
    return text.length > 0 ? text : null;
}

function normalizeBlueprintGameHistory(value: unknown): BlueprintGameHistoryEntry[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const out: BlueprintGameHistoryEntry[] = [];
    for (const item of value) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const record = item as Record<string, unknown>;
        out.push({
            id: String(record.id ?? ""),
            type: record.type === "menu" ? "menu" : "say",
            text: record.text == null ? "" : String(record.text),
            character: normalizeNullableHistoryString(record.character),
            avatar: normalizeBlueprintImageAssetValue(record.avatar),
            voice: normalizeNullableHistoryString(record.voice),
            voiceId: normalizeNullableHistoryString(record.voiceId),
            hasVoice: record.hasVoice === true,
            selected: normalizeNullableHistoryString(record.selected),
            isPending: record.isPending === true,
        });
    }
    return out;
}

/**
 * Clamp the autosave ring to plain JSON a graph can bind to, newest first.
 * Sorting here rather than at the source is what lets "the latest autosave" be
 * `entries[0]` in every graph that reads it.
 */
function normalizeAutoSaveEntries(value: unknown): AutoSaveEntry[] {
    if (!Array.isArray(value)) {
        return [];
    }
    const out: AutoSaveEntry[] = [];
    for (const item of value) {
        if (!item || typeof item !== "object") {
            continue;
        }
        const record = item as Record<string, unknown>;
        const id = String(record.id ?? "");
        if (!id) {
            continue;
        }
        out.push({
            id,
            slot: Number.isFinite(Number(record.slot)) ? Math.trunc(Number(record.slot)) : 0,
            timestamp: Number.isFinite(Number(record.timestamp)) ? Number(record.timestamp) : 0,
            createdAt: Number.isFinite(Number(record.createdAt)) ? Number(record.createdAt) : 0,
            preview: normalizeBlueprintImageAssetValue(record.preview),
            line: typeof record.line === "string" ? record.line : "",
            speaker: typeof record.speaker === "string" ? record.speaker : "",
            metadata: normalizeJsonValue(record.metadata),
        });
    }
    return out.sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * A host's answer for one slot's stamps, or null when it says there is no such slot.
 *
 * Anything that is not an object is `null` - "no slot" - while a present record with unreadable
 * numbers becomes 0s. That distinction is the node's `Exists` pin, so collapsing the two here would
 * make a missing slot indistinguishable from one saved at the epoch.
 */
function normalizeSaveRecordTimes(value: unknown): SaveRecordTimes | null {
    if (!value || typeof value !== "object") {
        return null;
    }
    const record = value as Record<string, unknown>;
    const toMs = (raw: unknown): number => (Number.isFinite(Number(raw)) ? Math.trunc(Number(raw)) : 0);
    return {
        savedAt: toMs(record.savedAt),
        createdAt: toMs(record.createdAt),
    };
}

/**
 * A host's answer for how long one slot was played, or null when it says there is no such slot.
 *
 * Same split as {@link normalizeSaveRecordTimes} for "no slot". Within a slot the two failures are
 * kept apart: an unusable reading (absent, negative, NaN) becomes `recorded: false` rather than a
 * confident zero, because zero is a claim about the player and false is a claim about the record.
 */
function normalizeSaveRecordPlaytime(value: unknown): SaveRecordPlaytime | null {
    if (!value || typeof value !== "object") {
        return null;
    }
    const record = value as Record<string, unknown>;
    const seconds = Number(record.seconds);
    const usable = record.recorded === true && Number.isFinite(seconds) && seconds >= 0;
    return {
        seconds: usable ? seconds : 0,
        recorded: usable,
    };
}

/**
 * A host's answer for where one slot stopped, or null when it says there is no such slot.
 *
 * Same split as {@link normalizeSaveRecordTimes}: a non-object is "no slot", while a present record
 * with nothing quotable becomes empty strings. The engine writes `lastSpeaker` as null for
 * narration, which is a real save with no speaker rather than a missing one.
 */
function normalizeSaveRecordLine(value: unknown): SaveRecordLine | null {
    if (!value || typeof value !== "object") {
        return null;
    }
    const record = value as Record<string, unknown>;
    const toText = (raw: unknown): string => (typeof raw === "string" ? raw : "");
    return {
        line: toText(record.line),
        speaker: toText(record.speaker),
    };
}

/**
 * A host's answer for which story one slot was written in, or null when it says there is no slot.
 *
 * Same split as {@link normalizeSaveRecordLine}: a non-object is "no slot", while a present record
 * with nothing to report becomes empty strings. The two fields are trimmed and kept apart rather
 * than folded - a stamp with an id and no name is a real slot whose story this build does not ship,
 * and reporting it as no story at all would lose exactly the fact a save screen wants to draw.
 */
function normalizeSaveRecordStory(value: unknown): SaveRecordStory | null {
    if (!value || typeof value !== "object") {
        return null;
    }
    const record = value as Record<string, unknown>;
    const toText = (raw: unknown): string => (typeof raw === "string" ? raw.trim() : "");
    return {
        id: toText(record.id),
        name: toText(record.name),
    };
}

function normalizeBlueprintChoiceCount(value: unknown): number {
    const count = Number(value);
    return Number.isInteger(count) && count > 0 ? count : 0;
}

function normalizeNullableString(raw: unknown): string | null {
    if (raw === null) {
        return null;
    }
    const s = String(raw ?? "").trim();
    return s.length > 0 ? s : null;
}


function normalizeImageFillMode(raw: unknown, fallback: ImageFillMode): ImageFillMode {
    return IMAGE_FILL_MODES.includes(raw as ImageFillMode) ? raw as ImageFillMode : fallback;
}

function normalizeImageCropPlacement(
    raw: unknown,
    fallback: ImageFillCropPlacement,
): ImageFillCropPlacement {
    const obj = raw && typeof raw === "object" && !Array.isArray(raw)
        ? raw as Partial<Record<keyof ImageFillCropPlacement, unknown>>
        : {};
    return {
        leftPct: finiteNumber(obj.leftPct, fallback.leftPct),
        topPct: finiteNumber(obj.topPct, fallback.topPct),
        widthPct: finiteNumber(obj.widthPct, fallback.widthPct),
        heightPct: finiteNumber(obj.heightPct, fallback.heightPct),
    };
}

function imageCropPlacementEqual(a: ImageFillCropPlacement, b: ImageFillCropPlacement): boolean {
    return a.leftPct === b.leftPct &&
        a.topPct === b.topPct &&
        a.widthPct === b.widthPct &&
        a.heightPct === b.heightPct;
}

function normalizeRecord(raw: unknown): Record<string, unknown> {
    return raw && typeof raw === "object" && !Array.isArray(raw)
        ? cloneJson(raw as Record<string, unknown>)
        : {};
}

function normalizeJsonValue(raw: unknown): unknown {
    if (raw === undefined) {
        return null;
    }
    try {
        const serialized = JSON.stringify(raw);
        return serialized === undefined ? null : JSON.parse(serialized);
    } catch {
        return null;
    }
}

function normalizeJsonRecord(raw: unknown): Record<string, unknown> {
    const value = normalizeJsonValue(raw);
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

function normalizeColor(raw: unknown, fallback: string): string {
    const s = String(raw ?? "").trim();
    return s.length > 0 ? s : fallback;
}

function normalizeTextAlign(raw: unknown, fallback: TextAlign): TextAlign {
    return raw === "left" || raw === "center" || raw === "right" ? raw : fallback;
}

function normalizeTextVerticalAlign(raw: unknown, fallback: TextVerticalAlign): TextVerticalAlign {
    return raw === "start" || raw === "center" || raw === "end" ? raw : fallback;
}

function normalizeFontWeight(raw: unknown, fallback: BlueprintTextProperties["fontWeight"]) {
    return raw === "normal" || raw === "600" || raw === "bold" ? raw : fallback;
}

function normalizeTextWrapMode(raw: unknown, fallback: TextWrapMode): TextWrapMode {
    return raw === "word" || raw === "character" || raw === "nowrap" ? raw : fallback;
}

function patchHas<K extends keyof BlueprintTextProperties>(
    patch: BlueprintTextPropertiesPatch,
    key: K,
): patch is BlueprintTextPropertiesPatch & Pick<BlueprintTextProperties, K> {
    return Object.prototype.hasOwnProperty.call(patch, key);
}

function normalizeTextPatch(
    current: BlueprintTextProperties,
    patch: BlueprintTextPropertiesPatch,
): BlueprintTextPropertiesPatch {
    const next: BlueprintTextPropertiesPatch = {};
    if (patchHas(patch, "text")) {
        next.text = normalizeString(patch.text, current.text);
    }
    if (patchHas(patch, "fontAssetId")) {
        next.fontAssetId = normalizeFontAssetId(patch.fontAssetId);
    }
    if (patchHas(patch, "fontSize")) {
        next.fontSize = Math.max(1, finiteNumber(patch.fontSize, current.fontSize));
    }
    if (patchHas(patch, "fontWeight")) {
        next.fontWeight = normalizeFontWeight(patch.fontWeight, current.fontWeight);
    }
    if (patchHas(patch, "color")) {
        next.color = normalizeColor(patch.color, current.color);
    }
    if (patchHas(patch, "textAlign")) {
        next.textAlign = normalizeTextAlign(patch.textAlign, current.textAlign);
    }
    if (patchHas(patch, "textVerticalAlign")) {
        next.textVerticalAlign = normalizeTextVerticalAlign(patch.textVerticalAlign, current.textVerticalAlign);
    }
    if (patchHas(patch, "lineHeight")) {
        next.lineHeight = Math.max(0.1, finiteNumber(patch.lineHeight, current.lineHeight));
    }
    if (patchHas(patch, "textWrapMode")) {
        next.textWrapMode = normalizeTextWrapMode(patch.textWrapMode, current.textWrapMode);
    }
    if (patchHas(patch, "effects")) {
        next.effects = cloneJson<ElementEffectValues>(normalizeElementEffectValues(patch.effects));
    }
    return next;
}

/** The appearance rows each text property a graph can set is painted from. */
const TEXT_APPEARANCE_KEYS_BY_PROPERTY: Partial<Record<keyof BlueprintTextProperties, readonly TextAppearancePropertyKey[]>> = {
    fontAssetId: ["fontAssetId"],
    fontSize: ["fontSize"],
    fontWeight: ["fontWeight"],
    color: ["color"],
    lineHeight: ["lineHeight"],
    effects: ["effectBlur", "effectTextShadow", "effectBlend", "effectFilter"],
};

/**
 * The appearance a text change has to carry beside its flat props, or nothing.
 *
 * A text with an appearance model - every text made in Studio has one - is painted from its default
 * variant's rows, with the flat props only the baseline under them. So a write of the colour alone
 * changed what a graph read back and nothing on screen. The rows are brought into step the way the
 * inspector brings them into step when an author edits the same property, starting from the
 * appearance `drawn` - the drawing being written - already shows.
 */
function textAppearanceChange(drawn: UIElement, changes: BlueprintTextPropertiesPatch): Record<string, unknown> {
    const appearance = (drawn.props as { appearance?: unknown } | undefined)?.appearance;
    if (!isAppearanceModel(appearance) || !isUsableAppearanceModel(appearance)) {
        return {};
    }
    const keys = (Object.keys(changes) as Array<keyof BlueprintTextProperties>)
        .flatMap(property => TEXT_APPEARANCE_KEYS_BY_PROPERTY[property] ?? []);
    if (keys.length === 0) {
        return {};
    }
    const flat = getTextProps({ ...drawn, props: { ...(drawn.props ?? {}), ...changes } });
    const next = syncTextAppearanceDefaultRowsFromProps(appearance, flat, keys);
    return next === appearance ? {} : { appearance: next };
}

function textPatchChanges(current: BlueprintTextProperties, patch: BlueprintTextPropertiesPatch): boolean {
    for (const [key, value] of Object.entries(patch) as Array<[keyof BlueprintTextProperties, unknown]>) {
        if (!jsonEquals(current[key], value)) {
            return true;
        }
    }
    return false;
}

function sliderPropertiesEqual(a: BlueprintSliderProperties, b: BlueprintSliderProperties): boolean {
    return (
        a.value === b.value &&
        a.normalizedValue === b.normalizedValue &&
        a.min === b.min &&
        a.max === b.max &&
        a.step === b.step
    );
}

function switchPropertiesEqual(a: BlueprintSwitchProperties, b: BlueprintSwitchProperties): boolean {
    return a.checked === b.checked;
}

/**
 * `devtools.log`, on its own, for the two hosts that have one.
 *
 * Separate from {@link createDevModeBlueprintHostApi} because a story row's host is not that one: it
 * is assembled in the story compiler from the few members a row may reach, and it needs this member
 * without the forty options the full factory takes. Written twice it would drift in the two places
 * an author reads it - the panel line and the console line - so it is written here.
 */
export function createBlueprintDevtoolsApi(
    emit: (event: BlueprintDebugEvent) => void,
): BlueprintHostApiRuntime["devtools"] {
    return {
        log: (level: string, message: string) => {
            const safeMessage = truncateDebugEventMessage(String(message));
            emitHostCall(emit, "devtools.log", "call");
            emit({ type: "devtools.log", level, message: safeMessage });
            const line = `[Blueprint devtools.${level}] ${safeMessage}`;
            if (level === "error") {
                console.error(line);
            } else if (level === "warn") {
                console.warn(line);
            } else {
                console.info(line);
            }
            emitHostCall(emit, "devtools.log", "return");
        },
    };
}

function emitHostCall(emit: (event: BlueprintDebugEvent) => void, capabilityId: string, phase: "call" | "return"): void {
    if (phase === "call") {
        emit({ type: "function.call", functionId: capabilityId });
    } else {
        emit({ type: "function.return", functionId: capabilityId });
    }
}

function scopedWidgetRuntimeKey(runtimeScopeId: string | undefined, activeSurfaceId: string, elementId: string): string {
    return `${runtimeScopeId ?? activeSurfaceId}\0${elementId}`;
}

function elementIdFromScopedWidgetRuntimeKey(scopedKey: string): string {
    const separatorIndex = scopedKey.indexOf("\0");
    return separatorIndex >= 0 ? scopedKey.slice(separatorIndex + 1) : scopedKey;
}

function normalizeGameSaveId(id: string): string {
    const safe = String(id ?? "").trim();
    if (!safe) {
        throw new Error(translate("blueprint.runtimeError.noSave"));
    }
    return safe;
}

function normalizeSentenceCps(cps: unknown): number {
    const value = typeof cps === "number" ? cps : Number(cps);
    if (!Number.isFinite(value)) {
        throw new Error(translate("blueprint.runtimeError.valueNotNumber", { name: translate("blueprint.port.cps") }));
    }
    if (value <= 0) {
        throw new Error(translate("blueprint.runtimeError.valueAbove", { name: translate("blueprint.port.cps"), min: "0" }));
    }
    return value;
}

/**
 * Every key a graph may read or write.
 *
 * A `Set` literal of a union type does not have to be exhaustive, so nothing here fails to
 * compile when a key is added to {@link BlueprintGamePreferenceKey} and forgotten in this list -
 * the node simply throws at runtime and the author sees a write that did nothing. The drift guard
 * in the tests beside this file is what actually holds the two together.
 */
const GAME_PREFERENCE_KEYS = new Set<BlueprintGamePreferenceKey>([
    "autoForward",
    "autoForwardDelay",
    "skip",
    "skipReadText",
    "muteOnWindowBlur",
    "skipping",
    "showDialog",
    "gameSpeed",
    "cps",
    "textRevealDuration",
    "voiceVolume",
    "voiceFadeDuration",
    "voiceEndMode",
    "bgmVolume",
    "soundVolume",
    "globalVolume",
    "skipDelay",
    "skipInterval",
]);

function normalizeGamePreferenceKey(key: unknown): BlueprintGamePreferenceKey {
    const safeKey = String(key ?? "").trim() as BlueprintGamePreferenceKey;
    if (!GAME_PREFERENCE_KEYS.has(safeKey)) {
        throw new Error(translate("blueprint.runtimeError.preferenceUnknown", { key: String(key ?? "") }));
    }
    return safeKey;
}

/**
 * The preference errors below name the key as it was asked for. Only a script reaches them with a
 * bad value - a preference node checks its own pin first and names the pin - and the key is the
 * word that script's author typed.
 */
function normalizeGamePreferenceNumber(key: BlueprintGamePreferenceKey, value: unknown): number {
    const safeValue = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(safeValue)) {
        throw new Error(translate("blueprint.runtimeError.valueNotNumber", { name: key }));
    }
    switch (key) {
        case "gameSpeed":
        case "cps":
        case "skipInterval":
            if (safeValue <= 0) {
                throw new Error(translate("blueprint.runtimeError.valueAbove", { name: key, min: "0" }));
            }
            break;
        case "voiceVolume":
        case "voiceFadeDuration":
        case "bgmVolume":
        case "soundVolume":
        case "globalVolume":
        case "skipDelay":
        case "autoForwardDelay":
        case "textRevealDuration":
            if (safeValue < 0) {
                throw new Error(translate("blueprint.runtimeError.valueAtLeast", { name: key, min: "0" }));
            }
            break;
        default:
            break;
    }
    return safeValue;
}

function normalizeGamePreferenceValue(
    key: BlueprintGamePreferenceKey,
    value: unknown,
): BlueprintGamePreferenceValue {
    switch (key) {
        case "autoForward":
        case "skip":
        case "skipReadText":
        case "muteOnWindowBlur":
        case "skipping":
        case "showDialog":
            if (typeof value !== "boolean") {
                throw new Error(translate("blueprint.runtimeError.valueNotBoolean", { name: key }));
            }
            return value;
        case "voiceEndMode": {
            const mode = String(value ?? "").trim();
            if (mode !== "fade" && mode !== "stop" && mode !== "none") {
                throw new Error(translate("blueprint.runtimeError.voiceEndModeInvalid", { name: key }));
            }
            return mode;
        }
        case "gameSpeed":
        case "cps":
        case "voiceVolume":
        case "voiceFadeDuration":
        case "bgmVolume":
        case "soundVolume":
        case "globalVolume":
        case "skipDelay":
        case "skipInterval":
        case "autoForwardDelay":
        case "textRevealDuration":
            return normalizeGamePreferenceNumber(key, value);
        default:
            throw new Error(translate("blueprint.runtimeError.preferenceUnknown", { key: String(key) }));
    }
}

/**
 * `Is Action Held` - whether the player is holding a gesture this surface reads as this action.
 *
 * Asked of the surface as well as the action, because a surface that does not answer the action is
 * not holding it: the answer has to match what the same input would fire there, and an interface
 * that fires nothing holds nothing.
 *
 * A control under the press takes the hold the way it takes a press: a panel-wide "hold to advance"
 * must not run while the player is holding the Back button down. It is asked of where the press
 * *landed* rather than of where the pointer is now, because it is one press throughout however far
 * it has since been dragged. Only a gesture a control never runs out of can be held - a scroll is
 * an instant, not a state - so the question is the plain one and never the scroller's.
 */
function readInputActionHeld(document: UIDocument, surfaceId: string, actionId: string): boolean {
    const trimmedId = actionId.trim();
    const def = trimmedId ? document.actions?.[trimmedId] : undefined;
    if (!def) {
        return false;
    }
    const surface = document.surfaces.find(entry => entry.id === surfaceId);
    const enablement = findUISurfaceActionEnablement(surface?.actions, trimmedId);
    if (!enablement) {
        return false;
    }
    const bindings = resolveSurfaceActionBindings(def);
    if (bindings.length === 0) {
        return false;
    }
    const tracker = getSharedInputHoldTracker();
    const held = tracker.read();
    return bindings.some(binding => {
        if (!isInputBindingHeld(binding, held)) {
            return false;
        }
        if (binding.kind !== "pointer") {
            return true;
        }
        const chain = readSurfaceHitChain({
            document,
            target: tracker.readPressTarget(binding.gesture),
            // Every surface rather than only the one asking: a press that landed on a control
            // belongs to that control wherever it was drawn, and a panel behind it has no better
            // claim on the gesture than the panel in front of it does.
            surfaceRoot: null,
        });
        return !hitChainHasOperableElement(chain);
    });
}

/**
 * Unified Host API implementation for Dev Mode (M3-full). Workspace editor does not instantiate this.
 */
export function createDevModeBlueprintHostApi(options: CreateBlueprintHostApiRuntimeOptions): BlueprintHostApiRuntime {
    const {
        document,
        scope,
        activeSurfaceId,
        runtimeScopeId,
        pageProps,
        frameParams,
        onFrameEmit,
        onStartStory,
        onIsInGame,
        onIsGameOverlay,
        onQuitGame,
        onWriteSave,
        onLoadSave,
        onDeleteSave,
        onListSaveIds,
        onGetSaveMetadata,
        onGetSaveTimes,
        onGetSaveLine,
        onGetSaveStory,
        onCaptureRun,
        onReadSaveGame,
        onGetSavePlaytime,
        onGetPlaytime,
        onGetTotalPlaytime,
        onGetSavePreview,
        onWriteAutoSave,
        onListAutoSaves,
        onGetHistory,
        onGetFuture,
        onRestoreHistory,
        onRedoHistory,
        onCanUndoHistory,
        onCanRedoHistory,
        onGetNametag,
        onGetSpeakerAvatar,
        onGetSpeakerColor,
        onGetCharacter,
        onGetNotifications,
        onPostNotification,
        onGetChoiceCount,
        onIsNvlMode,
        onIsCurrentTextRead,
        onIsTextRead,
        onClearTextRead,
        onIsSceneVisited,
        onIsOptionPicked,
        onClearVisited,
        onGetSavedVariable,
        onSetSavedVariable,
        onIsEndingReached,
        onIsDlcInstalled,
        onListEndings,
        onClearEndingState,
        onClearEndings,
        onSelectChoice,
        onNext,
        onSkip,
        onShowDialog,
        onHideDialog,
        onToggleDialogDisplay,
        onSetSentenceSpeed,
        onGetGamePreference,
        onSetGamePreference,
        onPlaySound,
        onStopSound,
        onPauseSound,
        onResumeSound,
        onSetSoundVolume,
        onSeekSound,
        onIsSoundPlaying,
        onSetPageMusic,
        onGetTrackVolume,
        onSetTrackVolume,
        onNetworkFetch,
        onMovePointer,
        onOpenExternal,
        onSaveScreenshot,
        onOpenScreenshotsFolder,
        onIsWindowFocused,
        onGetAudioOutputGain,
        onExportProgress,
        onImportProgress,
        onStorageDurability,
        audioTracks,
        onSubscribeGamePreferences,
        onLocaleChanged,
        emit,
        onOpenSurface,
        onReplaceSurface,
        onPageBack,
        onClearPages,
        onClearGameOverlay,
        onQuitApplication,
        onGetFullscreen,
        onSetFullscreen,
        onGetWindowScaleOptions,
        onGetWindowScale,
        onSetWindowScale,
        onGetWindowSize,
        onSetWindowSize,
        onShowLayer,
        onHideLayer,
        onHideLayerGroup,
        onWaitLayer,
        onCloseOwnLayer,
        onIsLayerMounted,
        onWidgetPatch,
        onElementFlush,
        widgetRuntimeStore,
        readWidgetPatches,
    } =
        options;
    const stateScopeId = runtimeScopeId ?? activeSurfaceId;
    const currentPageProps = normalizeJsonRecord(pageProps);
    const pendingFlushElementIds = new Set<string>();
    /**
     * This host API's own table, kept only when the host does not share its own - see
     * `readWidgetPatches` for why sharing is the rule wherever a game runs.
     */
    const ownPatches = readWidgetPatches ? null : new Map<string, DevModeWidgetRuntimePatch>();
    /**
     * What this scope's drawings show over the authored record, one address at a time.
     *
     * Read-only on purpose: the only way in is {@link emitWidgetPatch}, so a write reaches the
     * drawing and every reader by one road, and there is no second copy to fall out of step with it.
     */
    const runtimePatches: WidgetPatchReader = {
        get: address => (ownPatches ? ownPatches.get(address) : readWidgetPatches?.()?.[address]),
    };

    /**
     * What a drawing shows on its text site now, in the language the game is read in - the answer
     * `Get Text` and `Get Label` give, so a graph that reads a widget reads what the player sees.
     *
     * Words written at run time are what they are. Words a value binding gave are read back from the
     * drawing, which is the only place the binding's answer is kept; before the widget has drawn
     * one, the words it holds stand in. Anything else is resolved exactly as the widget resolves it
     * (`resolveUITextWords`): the key's words, or the element's own through its own unit.
     */
    const wordsOnScreen: WordsOnScreen = (address, drawn, held) => {
        const site = uiTextSiteOf(drawn.type);
        if (!site || wordsWrittenAt(runtimePatches, address, site.textProp)) {
            return held;
        }
        const reading = readUITextSite(drawn, site);
        if (!reading.key && reading.binding) {
            return widgetRuntimeStore.getDrawnBoundWords(scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, address))
                ?? held;
        }
        const config = options.localizationConfig;
        const host: UITextWordsHost = config
            ? {
                kind: "game",
                bundle: { ...config, tables: config.tables ?? {} },
                locale: readRuntimeLocale().locale ?? config.sourceLocale,
            }
            : { kind: "canvas", keys: null };
        return resolveUITextWords(
            { site, elementId: readUIWidgetAddressElementId(address), sourceText: held, localizationKey: reading.key },
            host,
        );
    };
    let flushScheduled = false;

    /**
     * Lay one write over a drawing: the host's table (which the drawing is painted from and every
     * host API on the scope reads), or this host API's own when it has none to share.
     */
    const emitWidgetPatch = (
        elementId: string,
        patch: DevModeWidgetRuntimePatch,
        options?: { widgetStateChanged?: boolean },
    ) => {
        // Unless the write also changed widget state beside the patch, which still has to be told.
        if (!options?.widgetStateChanged && isWidgetPatchUnchanged(runtimePatches.get(elementId), patch)) {
            return;
        }
        ownPatches?.set(elementId, mergeWidgetPatch(ownPatches.get(elementId), patch));
        onWidgetPatch(elementId, patch);
        widgetRuntimeStore.notifyRuntimePatchesChanged(options);
    };

    /**
     * Change props of one drawing, starting from what that drawing shows now.
     *
     * The one road every prop setter writes by. `change` is handed the drawing - the authored record
     * under every write this drawing has had, read at this address, so a row's copy of an element
     * and never the page's or another row's - and returns the props it changes, a group of fields
     * whole (see {@link DevModeWidgetRuntimePatch.props}). An empty answer writes nothing, and the
     * return value says whether anything was written.
     *
     * The setter is given the drawing rather than the record to build from because building from
     * the record wrote the author's value of every prop back over the drawing: the second write to
     * an image put the authored picture back over the one the first write had set, and a button's
     * pointer put back the label a graph had just changed - two nodes in a row, the second undoing
     * the first, nothing reported.
     */
    const changeWidgetProps = (
        address: string,
        record: UIElement,
        change: (drawn: UIElement) => Record<string, unknown>,
    ): boolean => {
        const changes = change(withWidgetPropOverride(record, runtimePatches, address));
        if (Object.keys(changes).length === 0) {
            return false;
        }
        emitWidgetPatch(address, { props: changes });
        return true;
    };

    const scheduleElementFlush = (elementId: string) => {
        if (!onElementFlush) {
            return;
        }
        const el = readDocumentElement(document, elementId);
        if (!el) {
            return;
        }
        pendingFlushElementIds.add(elementId);
        if (flushScheduled) {
            return;
        }
        flushScheduled = true;
        queueMicrotask(() => {
            flushScheduled = false;
            const elementIds = [...pendingFlushElementIds];
            pendingFlushElementIds.clear();
            for (const id of elementIds) {
                const target = readDocumentElement(document, id);
                if (!target) {
                    continue;
                }
                // Named to the graphs listening for it, so the element rather than the drawing:
                // `On Element Flush` heads pick themselves by element id, and a head cannot be
                // written against one row of a list or one placement of a component.
                const flushedElementId = readUIWidgetAddressElementId(id);
                void onElementFlush(
                    flushedElementId,
                    {
                        element: {
                            surfaceId: activeSurfaceId,
                            elementId: flushedElementId,
                            elementType: target.type,
                        },
                    },
                    id,
                );
            }
        });
    };

    const createDisplayableLayoutPatch = (
        elementId: string,
        patch: BlueprintDisplayablePropertiesPatch,
    ): NonNullable<DevModeWidgetRuntimePatch["layout"]> => {
        const layoutPatch: NonNullable<DevModeWidgetRuntimePatch["layout"]> = {};
        const assignFinite = (value: unknown): number | undefined => {
            if (typeof value !== "number" || !Number.isFinite(value)) {
                return undefined;
            }
            return value;
        };
        const x = assignFinite(patch.x);
        const y = assignFinite(patch.y);
        const width = assignFinite(patch.width);
        const height = assignFinite(patch.height);
        const rotation = assignFinite(patch.rotation);
        const opacity = assignFinite(patch.opacity);
        const currentLayout = readPatchedElementLayout(document, runtimePatches, elementId);
        const nextWidth = width ?? currentLayout.width;
        const nextHeight = height ?? currentLayout.height;
        const parentPosition =
            x !== undefined || y !== undefined
                ? readDisplayableParentSurfaceTopLeft(document, runtimePatches, elementId)
                : null;
        if (x !== undefined) {
            layoutPatch.x = x - (parentPosition?.x ?? 0) - Math.min(0, nextWidth);
        }
        if (y !== undefined) {
            layoutPatch.y = y - (parentPosition?.y ?? 0) - Math.min(0, nextHeight);
        }
        if (width !== undefined) {
            layoutPatch.width = width;
        }
        if (height !== undefined) {
            layoutPatch.height = height;
        }
        if (rotation !== undefined) {
            layoutPatch.rotation = rotation;
        }
        if (opacity !== undefined) {
            layoutPatch.opacity = opacity;
        }
        return layoutPatch;
    };

    const movePointerTo = async (
        surfaceId: string,
        point: BlueprintVector2D,
        options?: BlueprintPointerMoveOptions,
    ): Promise<BlueprintPointerMoveResult> => {
        if (!onMovePointer) {
            // No backend = nowhere to send it (editor preview, story preview). Reported rather than
            // thrown, the same degradation `network.fetch` takes.
            return {
                outcome: "unsupported",
                error: "The cursor cannot be moved here. Run the project in Dev Mode to try it.",
            };
        }
        const client = surfacePointToClientPoint(
            surfaceId,
            point,
            id => document.surfaces.find(surface => surface.id === id)?.designSize ?? null,
        );
        if (!client) {
            return { outcome: "failed", error: "That surface is not on screen, so the point has nowhere to be." };
        }
        return onMovePointer({
            clientX: client.x,
            clientY: client.y,
            durationSeconds: options?.durationSeconds,
            easing: options?.easing,
        });
    };

    return {
        navigation: {
            openSurface: async (surfaceId: string, props?: unknown) => {
                const cap = "navigation.openSurface";
                emitHostCall(emit, cap, "call");
                const targetSurfaceId = String(surfaceId ?? "").trim();
                if (!targetSurfaceId) {
                    // "None" in the page dropdown means no page, not one page fewer. This used to
                    // alias Go back, so an author who picked None to dismiss an overlay two pages
                    // deep landed on the page underneath and had no way to say what they meant.
                    await (onClearPages ?? onPageBack)();
                    emitHostCall(emit, cap, "return");
                    return;
                }
                const target = document.surfaces.find(s => s.id === targetSurfaceId);
                if (!target) {
                    emitHostCall(emit, cap, "return");
                    throw new Error(translate("blueprint.runtimeError.pageNotFound"));
                }
                await onOpenSurface(targetSurfaceId, normalizeJsonRecord(props));
                emitHostCall(emit, cap, "return");
            },
            replaceSurface: async (surfaceId: string, props?: unknown) => {
                const cap = "navigation.replaceSurface";
                emitHostCall(emit, cap, "call");
                try {
                    const targetSurfaceId = String(surfaceId ?? "").trim();
                    // Unlike Go Page, no page is not a meaning of its own here: replacing the page on
                    // top with nothing would leave the player looking at whatever was under it, which
                    // is Go back. Refused the way an unknown page is, on the node that asked.
                    if (!targetSurfaceId || !document.surfaces.some(s => s.id === targetSurfaceId)) {
                        throw new Error(translate("blueprint.runtimeError.pageNotFound"));
                    }
                    await (onReplaceSurface ?? onOpenSurface)(targetSurfaceId, normalizeJsonRecord(props));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getPageProps: () => {
                const cap = "navigation.getPageProps";
                emitHostCall(emit, cap, "call");
                const props = normalizeJsonRecord(currentPageProps);
                emitHostCall(emit, cap, "return");
                return props;
            },
            pageBack: async () => {
                const cap = "navigation.pageBack";
                emitHostCall(emit, cap, "call");
                await onPageBack();
                emitHostCall(emit, cap, "return");
            },
            clearPages: async () => {
                const cap = "navigation.clearPages";
                emitHostCall(emit, cap, "call");
                await (onClearPages ?? onPageBack)();
                emitHostCall(emit, cap, "return");
            },
            clearGameOverlay: async () => {
                const cap = "navigation.clearGameOverlay";
                emitHostCall(emit, cap, "call");
                // Hosts with no game behind their pages (the story preview) have nothing to clear,
                // which is the same answer this gives when a game is running but nothing is over it.
                await onClearGameOverlay?.();
                emitHostCall(emit, cap, "return");
            },
            quitApplication: async () => {
                const cap = "navigation.quitApplication";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onQuitApplication) {
                        throw new Error(translate("blueprint.runtimeError.needsWindow"));
                    }
                    await onQuitApplication();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getFullscreen: async () => {
                const cap = "navigation.getFullscreen";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onGetFullscreen) {
                        throw new Error(translate("blueprint.runtimeError.needsWindow"));
                    }
                    return (await onGetFullscreen()) === true;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setFullscreen: async (fullscreen: boolean) => {
                const cap = "navigation.setFullscreen";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onSetFullscreen) {
                        throw new Error(translate("blueprint.runtimeError.needsWindow"));
                    }
                    await onSetFullscreen(fullscreen === true);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getWindowScaleOptions: async () => {
                const cap = "navigation.getWindowScaleOptions";
                emitHostCall(emit, cap, "call");
                try {
                    const offered = onGetWindowScaleOptions ? await onGetWindowScaleOptions() : [];
                    // Ascending, and a copy: a graph that sorted or spliced the array in place
                    // would be editing what the shell handed out.
                    return [...offered].sort((a, b) => a - b);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getWindowScale: async () => {
                const cap = "navigation.getWindowScale";
                emitHostCall(emit, cap, "call");
                try {
                    // A shell with no window to size answers with the design size rather than
                    // throwing: nothing about the game is wrong, there is simply one size.
                    return onGetWindowScale ? Number(await onGetWindowScale()) : 1;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setWindowScale: async (scale: number) => {
                const cap = "navigation.setWindowScale";
                emitHostCall(emit, cap, "call");
                try {
                    await onSetWindowScale?.(Number(scale));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getWindowSize: async () => {
                const cap = "navigation.getWindowSize";
                emitHostCall(emit, cap, "call");
                try {
                    // Zero from a shell with no window of its own, which is what a stage that is
                    // not a window in the first place honestly measures.
                    const size = onGetWindowSize ? await onGetWindowSize() : null;
                    return {
                        width: Number(size?.width ?? 0),
                        height: Number(size?.height ?? 0),
                    };
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setWindowSize: async (width: number, height: number) => {
                const cap = "navigation.setWindowSize";
                emitHostCall(emit, cap, "call");
                try {
                    await onSetWindowSize?.(Number(width), Number(height));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            openExternal: async (request: BlueprintOpenExternalRequest) => {
                const cap = "navigation.openExternal";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onOpenExternal) {
                        // No backend = nowhere to send it (editor preview, story preview). Reported
                        // as a result rather than thrown, so a Page being previewed in Studio still
                        // lays out and the author's own branch is what runs.
                        return {
                            outcome: "failed" as const,
                            error: "Links cannot be opened here. Run the project in Dev Mode to open one.",
                        };
                    }
                    return await onOpenExternal(request);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            saveScreenshot: async () => {
                const cap = "navigation.saveScreenshot";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onSaveScreenshot) {
                        // No window to capture, or nowhere to keep the file: the web export, the
                        // editor canvas, the story preview. Reported as a result rather than thrown
                        // for the reason Open Link reports one - the author's Failed branch is what
                        // should run, on every platform where this is not a thing.
                        return {
                            outcome: "failed" as const,
                            path: null,
                            error: SCREENSHOT_UNSUPPORTED_MESSAGE,
                        };
                    }
                    return await onSaveScreenshot();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            openScreenshotsFolder: async () => {
                const cap = "navigation.openScreenshotsFolder";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onOpenScreenshotsFolder) {
                        return {
                            outcome: "failed" as const,
                            path: null,
                            error: SCREENSHOT_UNSUPPORTED_MESSAGE,
                        };
                    }
                    return await onOpenScreenshotsFolder();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isWindowFocused: async () => {
                const cap = "navigation.isWindowFocused";
                emitHostCall(emit, cap, "call");
                try {
                    // True from a host with no window of its own, which is what a panel that is
                    // only drawn while it is being looked at honestly answers.
                    return onIsWindowFocused ? (await onIsWindowFocused()) !== false : true;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        layers: {
            show: async (surfaceId: string, props?: unknown, showOptions?: BlueprintLayerShowOptions) => {
                const cap = "layers.show";
                emitHostCall(emit, cap, "call");
                try {
                    const targetSurfaceId = String(surfaceId ?? "").trim();
                    if (!targetSurfaceId) {
                        throw new Error(translate("blueprint.runtimeError.noPage"));
                    }
                    // Checked ahead of the host call: an author picked a page that has since been
                    // deleted. The failure is reported against the node that asked, which is
                    // where it is fixed; the id itself means nothing to the author.
                    if (!document.surfaces.some(surface => surface.id === targetSurfaceId)) {
                        throw new Error(translate("blueprint.runtimeError.pageNotFound"));
                    }
                    if (!onShowLayer) {
                        throw new Error(translate("blueprint.runtimeError.needsLayers"));
                    }
                    const group = typeof showOptions?.group === "string" && showOptions.group.trim()
                        ? showOptions.group.trim()
                        : null;
                    return onShowLayer({
                        surfaceId: targetSurfaceId,
                        props: normalizeJsonRecord(props),
                        modal: showOptions?.modal === true,
                        dismissible: showOptions?.dismissible !== false,
                        group,
                        ownerScopeId: stateScopeId,
                    });
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            hide: async (handle: string) => {
                const cap = "layers.hide";
                emitHostCall(emit, cap, "call");
                try {
                    await onHideLayer?.(String(handle ?? ""));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            hideGroup: async (group: string) => {
                const cap = "layers.hideGroup";
                emitHostCall(emit, cap, "call");
                try {
                    await onHideLayerGroup?.(String(group ?? "").trim());
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            wait: async (handle: string) => {
                const cap = "layers.wait";
                emitHostCall(emit, cap, "call");
                try {
                    // No host, or a handle naming nothing, both answer null rather than hanging. A
                    // wait that never returns is the one failure an author cannot see the shape of.
                    return (await onWaitLayer?.(String(handle ?? ""))) ?? null;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            closeSelf: async (result?: unknown) => {
                const cap = "layers.closeSelf";
                emitHostCall(emit, cap, "call");
                try {
                    if (onCloseOwnLayer?.(stateScopeId, result ?? null) !== true) {
                        // Not an error: the same page can be opened as a page and shown as a layer,
                        // and one wired to close itself has to survive being opened the other way.
                        emit({
                            type: "devtools.log",
                            level: "warn",
                            message: translate("blueprint.runtimeError.notALayer", {
                                node: translate("blueprint.node.closeThisLayer"),
                            }),
                        });
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isMounted: (handle: string) => {
                const cap = "layers.isMounted";
                emitHostCall(emit, cap, "call");
                const mounted = onIsLayerMounted?.(String(handle ?? "")) === true;
                emitHostCall(emit, cap, "return");
                return mounted;
            },
        },
        widget: {
            setVisible: async (elementId: string, visible: boolean) => {
                const cap = "widget.setVisible";
                emitHostCall(emit, cap, "call");
                if (!readDocumentElement(document, elementId)) {
                    emitHostCall(emit, cap, "return");
                    throw new Error(translate("blueprint.runtimeError.elementNotFound"));
                }
                const previous = readCommonProperties(
                    document,
                    widgetRuntimeStore,
                    runtimePatches,
                    scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                    elementId,
                ).visible;
                emitWidgetPatch(elementId, { visible });
                if (previous !== visible) {
                    scheduleElementFlush(elementId);
                }
                emitHostCall(emit, cap, "return");
            },
            setEnabled: async (elementId: string, enabled: boolean) => {
                const cap = "widget.setEnabled";
                emitHostCall(emit, cap, "call");
                if (!readDocumentElement(document, elementId)) {
                    emitHostCall(emit, cap, "return");
                    throw new Error(translate("blueprint.runtimeError.elementNotFound"));
                }
                const previous = readCommonProperties(
                    document,
                    widgetRuntimeStore,
                    runtimePatches,
                    scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                    elementId,
                ).enabled;
                emitWidgetPatch(elementId, { enabled });
                if (previous !== enabled) {
                    scheduleElementFlush(elementId);
                }
                emitHostCall(emit, cap, "return");
            },
            setVariant: async (elementId: string, variantId: string | null, options?: { waitForTransition?: boolean }) => {
                const cap = "widget.setVariant";
                emitHostCall(emit, cap, "call");
                assertAppearanceVariantId(document, elementId, variantId);
                const scopedKey = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
                const previous = widgetRuntimeStore.getVariantOverride(scopedKey);
                const before = readEffectiveDisplayableProperties(
                    document,
                    widgetRuntimeStore,
                    runtimePatches,
                    runtimeScopeId,
                    activeSurfaceId,
                    elementId,
                );
                const model = readAppearanceModel(document, elementId);
                const targetVariant = resolveVariantForSetVariant(model, variantId);
                const targetOpacity =
                    readAppearanceOpacity(document, widgetRuntimeStore, scopedKey, elementId, variantId) ??
                    readDisplayableProperties(document, elementId).opacity;
                // Changing the state moves an image's fade between the picture and the Displayable at
                // once, and only the Displayable's half is animated: it starts from what was on screen.
                const strengthOf = (id: string | null) =>
                    imageFillStrength(document, widgetRuntimeStore, scopedKey, elementId, id);
                const strengthAfter = strengthOf(variantId);
                const startOpacity = strengthAfter > 0
                    ? Math.min(1, (before.opacity * strengthOf(previous ?? null)) / strengthAfter)
                    : before.opacity;
                widgetRuntimeStore.setVariantOverride(scopedKey, variantId);
                const previousPatch = runtimePatches.get(elementId) ?? {};
                if (hasRuntimeOpacityPatch(previousPatch)) {
                    const layout = { ...(previousPatch.layout ?? {}) };
                    delete layout.opacity;
                    const nextPatch: DevModeWidgetRuntimePatch = {
                        ...previousPatch,
                        layout,
                    };
                    emitWidgetPatch(elementId, nextPatch);
                }
                const opacityTransition = variantDisplayableOpacityTransition(document, elementId, targetVariant);
                if (opacityTransition && startOpacity !== targetOpacity) {
                    widgetRuntimeStore.setDisplayableMotion(scopedKey, {
                        target: { opacity: [startOpacity, targetOpacity] },
                        transition: toDisplayableTransition(opacityTransition),
                        resetOnComplete: true,
                    });
                }
                if (previous !== variantId || before.opacity !== targetOpacity) {
                    scheduleElementFlush(elementId);
                }
                if (options?.waitForTransition) {
                    await sleepMs(variantWaitMs(targetVariant));
                }
                emitHostCall(emit, cap, "return");
            },
            getCommonProperties: (elementId: string) => {
                const cap = "widget.getCommonProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readCommonProperties(
                        document,
                        widgetRuntimeStore,
                        runtimePatches,
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        elementId,
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getTextProperties: (elementId: string) => {
                const cap = "widget.getTextProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readTextProperties(document, runtimePatches, elementId, wordsOnScreen);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setTextProperties: async (elementId: string, patch: BlueprintTextPropertiesPatch) => {
                const cap = "widget.setTextProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const current = readTextProperties(document, runtimePatches, elementId);
                    const el = assertTextElement(document, elementId);
                    const normalized = normalizeTextPatch(current, patch);
                    // Words given for the first time are written even when they equal the ones held:
                    // from now on they are shown as written, in every language, ahead of a key and a
                    // binding - which is a change whether or not the string is.
                    const firstWords = patchHas(normalized, "text") && !wordsWrittenAt(runtimePatches, elementId, "text");
                    if (!firstWords && !textPatchChanges(current, normalized)) {
                        return;
                    }
                    changeWidgetProps(elementId, el, drawn => ({ ...normalized, ...textAppearanceChange(drawn, normalized) }));
                    scheduleElementFlush(elementId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getButtonProperties: (elementId: string) => {
                const cap = "widget.getButtonProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readButtonProperties(document, runtimePatches, elementId, wordsOnScreen);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setButtonProperties: async (elementId: string, patch: Partial<BlueprintButtonProperties>) => {
                const cap = "widget.setButtonProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const el = assertButtonElement(document, elementId);
                    const current = readButtonProperties(document, runtimePatches, elementId);
                    const hasLabelPatch = Object.prototype.hasOwnProperty.call(patch, "label");
                    const hasCursorPatch = Object.prototype.hasOwnProperty.call(patch, "cursor");
                    const nextLabel = hasLabelPatch ? normalizeString(patch.label, current.label) : current.label;
                    const nextCursor =
                        hasCursorPatch && isButtonCursorValue(patch.cursor)
                            ? patch.cursor
                            : current.cursor;

                    const changed = changeWidgetProps(elementId, el, drawn => {
                        const changes: Record<string, unknown> = {};
                        // A label given for the first time is written even when it equals the one
                        // held - see `setTextProperties`.
                        if (hasLabelPatch && (nextLabel !== current.label || !wordsWrittenAt(runtimePatches, elementId, "label"))) {
                            changes.label = nextLabel;
                        }
                        if (hasCursorPatch && nextCursor !== current.cursor) {
                            // The pointer lives in the appearance's default row, so the appearance
                            // this drawing already has is the one to change - not the authored one.
                            const flat = { ...getButtonProps(drawn), cursor: nextCursor };
                            changes.cursor = nextCursor;
                            changes.appearance = patchButtonDefaultCursorAppearance(flat.appearance, flat, nextCursor);
                        }
                        return changes;
                    });
                    if (changed) {
                        scheduleElementFlush(elementId);
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getContainerProperties: (elementId: string) => {
                const cap = "widget.getContainerProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readContainerProperties(document, runtimePatches, elementId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setContainerProperties: async (elementId: string, patch: Partial<BlueprintContainerProperties>) => {
                const cap = "widget.setContainerProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const el = assertContainerElement(document, elementId);
                    const current = readContainerProperties(document, runtimePatches, elementId);
                    const clipContent = patch.clipContent === undefined ? current.clipContent : patch.clipContent === true;
                    if (clipContent === current.clipContent) {
                        return;
                    }
                    changeWidgetProps(elementId, el, () => ({ clipContent }));
                    scheduleElementFlush(elementId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getImageProperties: (elementId: string) => {
                const cap = "widget.getImageProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readImageProperties(document, runtimePatches, elementId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setImageProperties: async (elementId: string, patch: Partial<BlueprintImageProperties>) => {
                const cap = "widget.setImageProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const el = assertImageElement(document, elementId);
                    const current = readImageProperties(document, runtimePatches, elementId);
                    const hasAssetPatch = Object.prototype.hasOwnProperty.call(patch, "asset");
                    const assetId = hasAssetPatch
                        ? normalizeBlueprintImageAssetValue(patch.asset)?.assetId ?? null
                        : patch.assetId === undefined
                          ? current.assetId
                          : normalizeNullableString(patch.assetId);
                    const fitMode = patch.fitMode === undefined
                        ? current.fitMode
                        : normalizeImageFillMode(patch.fitMode, current.fitMode);
                    const cropRect = patch.cropRect === undefined
                        ? current.cropRect
                        : normalizeImageCropPlacement(patch.cropRect, current.cropRect);
                    const flipX = patch.flipX === undefined ? current.flipX : patch.flipX === true;
                    const flipY = patch.flipY === undefined ? current.flipY : patch.flipY === true;
                    const fillChanged = assetId !== current.assetId ||
                        fitMode !== current.fitMode ||
                        !imageCropPlacementEqual(cropRect, current.cropRect);
                    const flipChanged = flipX !== current.flipX || flipY !== current.flipY;
                    if (!fillChanged && !flipChanged) {
                        return;
                    }
                    changeWidgetProps(elementId, el, drawn => {
                        const changes: Record<string, unknown> = {};
                        if (fillChanged) {
                            // The fill this drawing shows, with this write's fields laid over it, and
                            // the appearance rows it paints from brought into step with it.
                            const nextFill: ImageFill = {
                                ...getRectangleLikeProps(drawn).imageFill,
                                mode: fitMode,
                                assetId,
                                cropPlacement: cropRect,
                            };
                            Object.assign(changes, buildImageFillPropsChange(drawn, nextFill));
                        }
                        if (flipChanged) {
                            changes.imageFlipX = flipX;
                            changes.imageFlipY = flipY;
                        }
                        return changes;
                    });
                    scheduleElementFlush(elementId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSliderProperties: (elementId: string) => {
                const cap = "widget.getSliderProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readSliderProperties(
                        document,
                        widgetRuntimeStore,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setSliderProperties: async (elementId: string, patch: BlueprintSliderPropertiesPatch) => {
                const cap = "widget.setSliderProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const before = readSliderProperties(
                        document,
                        widgetRuntimeStore,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                    const authored = readAuthoredSliderProperties(document, elementId);
                    const after = widgetRuntimeStore.setSliderProperties(
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        authored,
                        patch,
                    );
                    if (!sliderPropertiesEqual(before, after)) {
                        scheduleElementFlush(elementId);
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSwitchProperties: (elementId: string) => {
                const cap = "widget.getSwitchProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readSwitchProperties(
                        document,
                        widgetRuntimeStore,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setSwitchProperties: async (elementId: string, patch: BlueprintSwitchPropertiesPatch) => {
                const cap = "widget.setSwitchProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const before = readSwitchProperties(
                        document,
                        widgetRuntimeStore,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                    const authored = readAuthoredSwitchProperties(document, elementId);
                    const after = widgetRuntimeStore.setSwitchProperties(
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        authored,
                        patch,
                    );
                    if (!switchPropertiesEqual(before, after)) {
                        scheduleElementFlush(elementId);
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getTextInputProperties: (elementId: string) => {
                const cap = "widget.getTextInputProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readTextInputProperties(
                        document,
                        widgetRuntimeStore,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setTextInputProperties: async (elementId: string, patch: BlueprintTextInputPropertiesPatch) => {
                const cap = "widget.setTextInputProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const before = readTextInputProperties(
                        document,
                        widgetRuntimeStore,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                    const authored = readAuthoredTextInputProperties(document, elementId);
                    const after = widgetRuntimeStore.setTextInputProperties(
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        authored,
                        patch,
                    );
                    if (before.value !== after.value) {
                        scheduleElementFlush(elementId);
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getListProperties: (elementId: string) => {
                const cap = "widget.getListProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readListProperties(
                        document,
                        scope,
                        widgetRuntimeStore,
                        runtimeScopeId,
                        activeSurfaceId,
                        stateScopeId,
                        currentPageProps,
                        elementId,
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setListItems: async (elementId: string, items: readonly unknown[]) => {
                const cap = "widget.setListItems";
                emitHostCall(emit, cap, "call");
                try {
                    assertListElement(document, elementId);
                    widgetRuntimeStore.setListItems(
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        items,
                    );
                    scheduleElementFlush(elementId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setListSelectedIndex: async (elementId: string, index: number) => {
                const cap = "widget.setListSelectedIndex";
                emitHostCall(emit, cap, "call");
                try {
                    assertListElement(document, elementId);
                    const before = readListProperties(
                        document,
                        scope,
                        widgetRuntimeStore,
                        runtimeScopeId,
                        activeSurfaceId,
                        stateScopeId,
                        currentPageProps,
                        elementId,
                    ).selectedIndex;
                    const next = Math.trunc(index);
                    widgetRuntimeStore.setListSelectedIndex(
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        next,
                    );
                    if (before !== next) {
                        scheduleElementFlush(elementId);
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            scrollListToIndex: async (elementId: string, index: number) => {
                const cap = "widget.scrollListToIndex";
                emitHostCall(emit, cap, "call");
                try {
                    assertListElement(document, elementId);
                    widgetRuntimeStore.requestListScroll(
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        { kind: "index", index: Math.max(0, Math.trunc(index)) },
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            scrollListToTop: async (elementId: string) => {
                const cap = "widget.scrollListToTop";
                emitHostCall(emit, cap, "call");
                try {
                    assertListElement(document, elementId);
                    widgetRuntimeStore.requestListScroll(
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        { kind: "top" },
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            scrollListToBottom: async (elementId: string) => {
                const cap = "widget.scrollListToBottom";
                emitHostCall(emit, cap, "call");
                try {
                    assertListElement(document, elementId);
                    widgetRuntimeStore.requestListScroll(
                        scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        { kind: "bottom" },
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getMeasuredRect: (elementId: string) => {
                const cap = "widget.getMeasuredRect";
                emitHostCall(emit, cap, "call");
                try {
                    // Existence is still checked against the document: a measurement for an id no
                    // surface holds would be a silent null indistinguishable from "not painted yet",
                    // and the two want different things from the author.
                    requireDocumentElement(document, elementId);
                    // The address, not the element: the drawing it names is the copy to measure.
                    return measureElementSurfaceRect(
                        elementId,
                        surfaceId => document.surfaces.find(surface => surface.id === surfaceId)?.designSize ?? null,
                    )?.rect ?? null;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getDisplayableProperties: (elementId: string) => {
                const cap = "widget.getDisplayableProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readEffectiveDisplayableProperties(
                        document,
                        widgetRuntimeStore,
                        runtimePatches,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setDisplayableProperties: async (elementId: string, patch: BlueprintDisplayablePropertiesPatch) => {
                const cap = "widget.setDisplayableProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const current = readEffectiveDisplayableProperties(
                        document,
                        widgetRuntimeStore,
                        runtimePatches,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                    const assignFinite = (value: unknown): number | undefined => {
                        if (typeof value !== "number" || !Number.isFinite(value)) {
                            return undefined;
                        }
                        return value;
                    };
                    const offsetX = assignFinite(patch.offsetX);
                    const offsetY = assignFinite(patch.offsetY);
                    const layoutPatch = createDisplayableLayoutPatch(elementId, patch);
                    const scopedKey = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
                    if (offsetX !== undefined || offsetY !== undefined) {
                        // Offsets are persistent state, so they go to the base transform, NOT the
                        // one-shot motion slot: a later motion (variant opacity transition, shake)
                        // replacing the slot used to evict the offset and reset the widget to its
                        // un-offset origin. A motion currently animating x/y keeps visual control
                        // until it clears; the pose then converges on this base.
                        widgetRuntimeStore.setDisplayableBaseTransform(scopedKey, {
                            ...(offsetX !== undefined ? { offsetX } : {}),
                            ...(offsetY !== undefined ? { offsetY } : {}),
                        });
                    }
                    const previousPatch = runtimePatches.get(elementId) ?? {};
                    const nextPatch: DevModeWidgetRuntimePatch = {
                        ...previousPatch,
                        layout: {
                            ...(previousPatch.layout ?? {}),
                            ...layoutPatch,
                        },
                    };
                    if (patch.visible !== undefined) {
                        nextPatch.visible = patch.visible;
                    }
                    if (patch.display !== undefined) {
                        nextPatch.display = patch.display;
                    }
                    if (Object.keys(nextPatch.layout ?? {}).length === 0) {
                        delete nextPatch.layout;
                    }
                    emitWidgetPatch(elementId, nextPatch);
                    const next = readEffectiveDisplayableProperties(
                        document,
                        widgetRuntimeStore,
                        runtimePatches,
                        runtimeScopeId,
                        activeSurfaceId,
                        elementId,
                    );
                    if (
                        current.position.x !== next.position.x ||
                        current.position.y !== next.position.y ||
                        current.size.width !== next.size.width ||
                        current.size.height !== next.size.height ||
                        current.rotation !== next.rotation ||
                        current.opacity !== next.opacity ||
                        current.offset.x !== next.offset.x ||
                        current.offset.y !== next.offset.y ||
                        current.display !== next.display ||
                        current.visible !== next.visible
                    ) {
                        scheduleElementFlush(elementId);
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            animateDisplayable: async (elementId: string, request: BlueprintDisplayableMotionRequest) => {
                const cap = "widget.animateDisplayable";
                emitHostCall(emit, cap, "call");
                try {
                    const waitMs = displayableMotionWaitMs(request.transition) * (request.resetOnComplete ? 2 : 1);
                    const scopedKey = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
                    const motion = widgetRuntimeStore.setDisplayableMotion(
                        scopedKey,
                        request,
                    );
                    if (waitMs > 0 && hasExplicitDisplayableMotionKeyframes(request.target)) {
                        await waitForDisplayableMotionStartFrame();
                        if (widgetRuntimeStore.getDisplayableMotion(scopedKey)?.id !== motion.id) {
                            return motion;
                        }
                    }
                    // Waited on in the store, not in this host API: a `Stop Animation` that ends it
                    // may come from any graph of the game, and this host API may be replaced under
                    // this very wait (see `waitForDisplayableMotion`).
                    const waitReason = await widgetRuntimeStore.waitForDisplayableMotion(motion.id, waitMs);
                    // Hold-mode motions ("after: hold") commit their final pose into persistent
                    // state on natural completion and release the one-shot motion slot in the
                    // same update: absolute x/y (commitLayoutOnComplete), rotation, and opacity
                    // fold into the layout patch; held x/y offsets and scale fold into the base
                    // transform. Committing and clearing together lets EditorNodeWrapper wipe
                    // the leftover DOM transform in the same React commit as the layout change
                    // (no double offset, no flash-back), and the committed pose survives the
                    // next motion replacing the slot.
                    if (waitReason === "completed" && !request.resetOnComplete) {
                        const currentMotion = widgetRuntimeStore.getDisplayableMotion(scopedKey);
                        if (currentMotion?.id === motion.id) {
                            const beforeCommit = readEffectiveDisplayableProperties(
                                document,
                                widgetRuntimeStore,
                                runtimePatches,
                                runtimeScopeId,
                                activeSurfaceId,
                                elementId,
                            );
                            const finalX = finalDisplayableMotionValue(request.target.x);
                            const finalY = finalDisplayableMotionValue(request.target.y);
                            const finalScale = finalDisplayableMotionValue(request.target.scale);
                            const finalRotate = finalDisplayableMotionValue(request.target.rotate);
                            const heldOpacity = finalDisplayableMotionValue(request.target.opacity);
                            const layoutCommit: BlueprintDisplayablePropertiesPatch = {
                                ...(request.commitLayoutOnComplete ?? {}),
                            };
                            if (finalRotate !== undefined) {
                                layoutCommit.rotation = finalRotate;
                            }
                            if (heldOpacity !== undefined) {
                                layoutCommit.opacity = normalizeDisplayableOpacity(heldOpacity);
                            }
                            const basePatch: Partial<UIDisplayableBaseTransform> = {};
                            // An absolute x/y layout commit consumes the whole translate delta;
                            // the base offset on that axis must return to zero or the layout move
                            // would double-apply it. Otherwise the held offset becomes the new base.
                            if (layoutCommit.x !== undefined) {
                                basePatch.offsetX = 0;
                            } else if (finalX !== undefined) {
                                basePatch.offsetX = finalX;
                            }
                            if (layoutCommit.y !== undefined) {
                                basePatch.offsetY = 0;
                            } else if (finalY !== undefined) {
                                basePatch.offsetY = finalY;
                            }
                            if (finalScale !== undefined) {
                                basePatch.scale = finalScale;
                            }
                            const layoutPatch = createDisplayableLayoutPatch(elementId, layoutCommit);
                            let nextPatch: DevModeWidgetRuntimePatch = runtimePatches.get(elementId) ?? {};
                            if (Object.keys(layoutPatch).length > 0) {
                                nextPatch = {
                                    ...nextPatch,
                                    layout: {
                                        ...(nextPatch.layout ?? {}),
                                        ...layoutPatch,
                                    },
                                };
                            }
                            const baseChanged = Object.keys(basePatch).length > 0
                                ? widgetRuntimeStore.setDisplayableBaseTransform(scopedKey, basePatch, { silent: true })
                                : false;
                            const motionCleared = widgetRuntimeStore.clearDisplayableMotion(scopedKey, {
                                silent: true,
                            });
                            emitWidgetPatch(elementId, nextPatch, { widgetStateChanged: motionCleared || baseChanged });
                            const afterCommit = readEffectiveDisplayableProperties(
                                document,
                                widgetRuntimeStore,
                                runtimePatches,
                                runtimeScopeId,
                                activeSurfaceId,
                                elementId,
                            );
                            if (
                                beforeCommit.position.x !== afterCommit.position.x ||
                                beforeCommit.position.y !== afterCommit.position.y ||
                                beforeCommit.offset.x !== afterCommit.offset.x ||
                                beforeCommit.offset.y !== afterCommit.offset.y ||
                                beforeCommit.rotation !== afterCommit.rotation ||
                                beforeCommit.opacity !== afterCommit.opacity
                            ) {
                                scheduleElementFlush(elementId);
                            }
                        }
                    }
                    return motion;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            stopDisplayableAnimation: async (animationId: string) => {
                const cap = "widget.stopDisplayableAnimation";
                emitHostCall(emit, cap, "call");
                try {
                    // "Stop Animation" cancels: the motion is discarded without committing any
                    // layout/base state, and the widget snaps back to its base pose (authored
                    // layout + persistent offsets) via EditorNodeWrapper's cleared-motion reset.
                    // Freezing the mid-flight pose is not an option here: this store never sees
                    // DOM-sampled values, and getDisplayableProperties already reports base
                    // values after a stop, so the DOM must match what blueprints read.
                    const cleared = widgetRuntimeStore.clearDisplayableMotionById(animationId);
                    if (cleared) {
                        scheduleElementFlush(elementIdFromScopedWidgetRuntimeKey(cleared.elementId));
                    }
                    widgetRuntimeStore.settleDisplayableMotionWaits(animationId, "stopped");
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getFrameProperties: (elementId: string) => {
                const cap = "widget.getFrameProperties";
                emitHostCall(emit, cap, "call");
                try {
                    return readEffectiveFrameProperties(document, runtimePatches, elementId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setFrameProperties: async (elementId: string, patch: Partial<BlueprintFrameProperties>) => {
                const cap = "widget.setFrameProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const el = assertFrameElement(document, elementId);
                    const current = readEffectiveFrameProperties(document, runtimePatches, elementId);
                    const targetSurfaceId = patch.targetSurfaceId === undefined
                        ? current.targetSurfaceId
                        : normalizeNullableString(patch.targetSurfaceId);
                    const params = patch.params === undefined ? current.params : normalizeRecord(patch.params);
                    if (targetSurfaceId === current.targetSurfaceId && jsonEquals(params, current.params)) {
                        return;
                    }
                    changeWidgetProps(elementId, el, () => ({ targetSurfaceId, params }));
                    const nextPatch: DevModeWidgetRuntimePatch = {
                        ...(runtimePatches.get(elementId) ?? {}),
                        frame: {
                            targetSurfaceId,
                            params,
                        },
                    };
                    emitWidgetPatch(elementId, nextPatch);
                    scheduleElementFlush(elementId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getVideoProperties: (elementId: string) => {
                const cap = "widget.getVideoProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const el = assertVideoElement(document, elementId);
                    const props = normalizeVideoProps(withWidgetPropOverride(el, runtimePatches, elementId).props);
                    return {
                        ...widgetRuntimeStore.readVideoPlayback(
                            scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId),
                        ),
                        volume: props.volume,
                        muted: props.muted,
                        loop: props.loop,
                        playbackRate: props.playbackRate,
                    };
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setVideoProperties: async (elementId: string, patch: BlueprintVideoPropertiesPatch) => {
                const cap = "widget.setVideoProperties";
                emitHostCall(emit, cap, "call");
                try {
                    const el = assertVideoElement(document, elementId);
                    const changed = changeWidgetProps(elementId, el, drawn => {
                        const current = normalizeVideoProps(drawn.props);
                        // Through the widget's own normalizer, so a graph cannot set what the inspector
                        // could not: a volume past 1, a speed the element would refuse.
                        const next = normalizeVideoProps({ ...current, ...patch });
                        const changes: Record<string, unknown> = {};
                        for (const key of ["volume", "muted", "loop", "playbackRate"] as const) {
                            if (patch[key] !== undefined && next[key] !== current[key]) {
                                changes[key] = next[key];
                            }
                        }
                        return changes;
                    });
                    if (changed) {
                        scheduleElementFlush(elementId);
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            controlVideo: async (elementId: string, command: BlueprintVideoCommand) => {
                const cap = "widget.controlVideo";
                emitHostCall(emit, cap, "call");
                try {
                    assertVideoElement(document, elementId);
                    const key = scopedWidgetRuntimeKey(runtimeScopeId, activeSurfaceId, elementId);
                    if (command.kind === "play" || command.kind === "pause") {
                        widgetRuntimeStore.requestVideoPlayback(key, { playing: command.kind === "play" });
                    } else if (command.kind === "stop") {
                        widgetRuntimeStore.requestVideoPlayback(key, { playing: false, seekSeconds: 0 });
                    } else if (command.kind === "seek") {
                        const seconds = Number(command.seconds);
                        widgetRuntimeStore.requestVideoPlayback(key, { seekSeconds: Number.isFinite(seconds) ? seconds : 0 });
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        state: {
            get: (scopeKind: string, key: string) => {
                emit({ type: "state.read", scope: scopeKind, key });
                if (scopeKind === "surface") {
                    return toBlueprintVisibleValue(scope.getSurfaceStore(stateScopeId).get(key));
                }
                if (scopeKind === "global") {
                    return toBlueprintVisibleValue(scope.globalGet(key));
                }
                if (scopeKind === "persistence") {
                    return toBlueprintVisibleValue(scope.persistenceGet(key));
                }
                return null;
            },
            set: (scopeKind: string, key: string, value: unknown) => {
                const nextValue = toBlueprintVisibleValue(value);
                if (scopeKind === "surface") {
                    scope.getSurfaceStore(stateScopeId).set(key, nextValue);
                } else if (scopeKind === "global") {
                    scope.globalSet(key, nextValue);
                } else if (scopeKind === "persistence") {
                    scope.persistenceSet(key, nextValue);
                }
                emit({ type: "state.write", scope: scopeKind, key });
            },
        },
        persistence: {
            get: async (key: string) => {
                emitHostCall(emit, "persistence.get", "call");
                try {
                    return toBlueprintVisibleValue(await scope.persistenceGetAsync(key));
                } finally {
                    emitHostCall(emit, "persistence.get", "return");
                }
            },
            set: (key: string, value: unknown) =>
                scope.observeMutation("set", key, async () => {
                    emitHostCall(emit, "persistence.set", "call");
                    try {
                        await scope.persistenceSet(key, toBlueprintVisibleValue(value));
                        emit({ type: "state.write", scope: "persistence", key });
                    } finally {
                        emitHostCall(emit, "persistence.set", "return");
                    }
                }),
        },
        localization: {
            getConfig: () => options.localizationConfig ?? null,
            getLocale: async () => {
                emitHostCall(emit, "localization.getLocale", "call");
                try {
                    const config = options.localizationConfig;
                    const known = (value: unknown): value is string =>
                        typeof value === "string"
                        && value.length > 0
                        && Boolean(config?.locales.some(locale => locale.code === value));
                    // The session map is consulted first, and not as a cache. The language matched
                    // from the player's system at boot is held session-only - re-derived every
                    // launch rather than pinned, so the game follows an OS language change - and
                    // therefore exists nowhere else. An async read would not merely miss it: it
                    // writes what the store answered back into the map, so asking would EVICT the
                    // language the game is currently being read in. Every writer updates the map
                    // synchronously, so it is never behind the store.
                    const session = scope.persistenceGet(LOCALE_STORAGE_KEY);
                    if (known(session)) {
                        return session;
                    }
                    const stored = await scope.persistenceGetAsync(LOCALE_STORAGE_KEY);
                    return known(stored) ? stored : config?.sourceLocale ?? "";
                } finally {
                    emitHostCall(emit, "localization.getLocale", "return");
                }
            },
            setLocale: async (code: string) => {
                emitHostCall(emit, "localization.setLocale", "call");
                try {
                    // The host owns the write, because one of the answers a project can give is
                    // "not yet": a language kept for the next launch must not touch the key this
                    // session reads, and a write already made cannot be taken back without the
                    // player watching it happen. A host with no game to be inconsistent with (the
                    // editor preview) leaves the option unset and gets the plain write.
                    if (onLocaleChanged) {
                        await onLocaleChanged(code);
                    } else {
                        await scope.persistenceSet(LOCALE_STORAGE_KEY, code);
                    }
                    // Marks the node as having run, which is what a graph author is watching for.
                    // Which key it landed in is the host's business and its own store event.
                    emit({ type: "state.write", scope: "persistence", key: LOCALE_STORAGE_KEY });
                } finally {
                    emitHostCall(emit, "localization.setLocale", "return");
                }
            },
        },
        voice: {
            listLocales: () => [...(options.voiceConfig?.voicedLocales ?? [])],
            getLocale: async () => {
                emitHostCall(emit, "voice.getLocale", "call");
                try {
                    const locales = options.voiceConfig?.voicedLocales ?? [];
                    const stored = await scope.persistenceGetAsync(VOICE_LOCALE_STORAGE_KEY);
                    if (typeof stored === "string" && stored && locales.some(entry => entry.code === stored)) {
                        return stored;
                    }
                    return locales[0]?.code ?? "";
                } finally {
                    emitHostCall(emit, "voice.getLocale", "return");
                }
            },
            setLocale: async (code: string) => {
                emitHostCall(emit, "voice.setLocale", "call");
                try {
                    // A plain persistence write, exactly like the text language. GameApp watches this
                    // key and re-points the running compile's take table, so the next line is in the
                    // new dub without a recompile.
                    await scope.persistenceSet(VOICE_LOCALE_STORAGE_KEY, code);
                    emit({ type: "state.write", scope: "persistence", key: VOICE_LOCALE_STORAGE_KEY });
                } finally {
                    emitHostCall(emit, "voice.setLocale", "return");
                }
            },
            play: async (unitId: string) => {
                const cap = "voice.play";
                emitHostCall(emit, cap, "call");
                try {
                    if (!options.onPlayVoice) {
                        return false;
                    }
                    return await options.onPlayVoice(String(unitId ?? "").trim());
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            playChoice: async (unitId: string, playOptions?: { interruptOthers?: boolean }) => {
                const cap = "voice.playChoice";
                emitHostCall(emit, cap, "call");
                try {
                    if (!options.onPlayChoiceVoice) {
                        return false;
                    }
                    return await options.onPlayChoiceVoice(String(unitId ?? "").trim(), {
                        interruptOthers: playOptions?.interruptOthers === true,
                    });
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        frame: {
            getParam: (key: string) => {
                emitHostCall(emit, "frame.getParam", "call");
                const source = frameParams && Object.prototype.hasOwnProperty.call(frameParams, key)
                    ? frameParams
                    : currentPageProps;
                const value = source[key];
                emitHostCall(emit, "frame.getParam", "return");
                return toBlueprintVisibleValue(value);
            },
            emit: async (eventName: string, data: unknown) => {
                const cap = "frame.emit";
                emitHostCall(emit, cap, "call");
                const safeEventName = String(eventName ?? "").trim();
                if (safeEventName && onFrameEmit) {
                    await onFrameEmit(safeEventName, toBlueprintVisibleValue(data));
                }
                emitHostCall(emit, cap, "return");
            },
        },
        game: {
            startStory: async (
                request: DevModeStartStoryRequest,
                options?: { inheritSavedGame?: unknown },
            ) => {
                const cap = "game.startStory";
                emitHostCall(emit, cap, "call");
                try {
                    const storyId = String(request?.storyId ?? "").trim();
                    const sceneId = String(request?.sceneId ?? "").trim();
                    const startBlockId = String(request?.startBlockId ?? "").trim();
                    if (!storyId) {
                        throw new Error(translate("blueprint.runtimeError.pickStory", { node: translate("blueprint.node.startGame") }));
                    }
                    if (!sceneId) {
                        throw new Error(translate("blueprint.runtimeError.pickScene", { node: translate("blueprint.node.startGame") }));
                    }
                    if (!onStartStory) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.startGame") }));
                    }
                    // `startBlockId` is forwarded rather than dropped: the node has always carried
                    // a `From Row` pin and the request has always had somewhere to put it, so a
                    // graph launching a story at a row was silently getting the scene from the top.
                    await onStartStory(
                        { storyId, sceneId, ...(startBlockId ? { startBlockId } : {}) },
                        options?.inheritSavedGame === undefined
                            ? undefined
                            : { inheritSavedGame: options.inheritSavedGame },
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            captureRun: () => {
                const cap = "game.captureRun";
                emitHostCall(emit, cap, "call");
                try {
                    return onCaptureRun ? onCaptureRun() ?? null : null;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            readSaveGame: async (id: string) => {
                const cap = "game.readSaveGame";
                emitHostCall(emit, cap, "call");
                try {
                    const saveId = normalizeGameSaveId(id);
                    if (!onReadSaveGame) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    return (await onReadSaveGame(saveId)) ?? null;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isInGame: () => {
                const cap = "game.isInGame";
                emitHostCall(emit, cap, "call");
                try {
                    return onIsInGame ? onIsInGame() === true : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isGameOverlay: () => {
                const cap = "game.isGameOverlay";
                emitHostCall(emit, cap, "call");
                try {
                    return onIsGameOverlay ? onIsGameOverlay() === true : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            quit: async (surfaceId: string) => {
                const cap = "game.quit";
                emitHostCall(emit, cap, "call");
                try {
                    const targetSurfaceId = String(surfaceId ?? "").trim();
                    if (!targetSurfaceId) {
                        throw new Error(translate("blueprint.runtimeError.pickPage", { node: translate("blueprint.node.quitGame") }));
                    }
                    if (!onQuitGame) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.quitGame") }));
                    }
                    await onQuitGame(targetSurfaceId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            writeSave: (id: string, metadata?: unknown, screenshot?: boolean) =>
                scope.observeMutation("save", id, async () => {
                    const cap = "game.writeSave";
                    emitHostCall(emit, cap, "call");
                    try {
                        const saveId = normalizeGameSaveId(id);
                        if (!onWriteSave) {
                            throw new Error(translate("blueprint.runtimeError.needsSaves"));
                        }
                        await onWriteSave(saveId, normalizeJsonValue(metadata), screenshot === true);
                    } finally {
                        emitHostCall(emit, cap, "return");
                    }
                }),
            loadSave: async (id: string) => {
                const cap = "game.loadSave";
                emitHostCall(emit, cap, "call");
                try {
                    const saveId = normalizeGameSaveId(id);
                    if (!onLoadSave) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    // Anything other than an explicit false is a load: a host wired before this
                    // returned a value at all resolves undefined, and its saves did apply.
                    return (await onLoadSave(saveId)) !== false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            deleteSave: (id: string) =>
                scope.observeMutation("delete", id, async () => {
                    const cap = "game.deleteSave";
                    emitHostCall(emit, cap, "call");
                    try {
                        const saveId = normalizeGameSaveId(id);
                        if (!onDeleteSave) {
                            throw new Error(translate("blueprint.runtimeError.needsSaves"));
                        }
                        await onDeleteSave(saveId);
                    } finally {
                        emitHostCall(emit, cap, "return");
                    }
                }),
            listSaveIds: async () => {
                const cap = "game.listSaveIds";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onListSaveIds) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    const ids = await onListSaveIds();
                    return [...ids].map(id => String(id));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSaveMetadata: async (id: string) => {
                const cap = "game.getSaveMetadata";
                emitHostCall(emit, cap, "call");
                try {
                    const saveId = normalizeGameSaveId(id);
                    if (!onGetSaveMetadata) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    return normalizeJsonValue(await onGetSaveMetadata(saveId));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getPlaytime: () => {
                const cap = "game.getPlaytime";
                emitHostCall(emit, cap, "call");
                try {
                    // Zero rather than a throw when no host is counting: a title screen asking how
                    // long this run has gone before any run exists is a fair question with a real
                    // answer, and the story preview has no stopwatch at all.
                    const value = onGetPlaytime ? Number(onGetPlaytime()) : 0;
                    return Number.isFinite(value) && value > 0 ? value : 0;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getTotalPlaytime: () => {
                const cap = "game.getTotalPlaytime";
                emitHostCall(emit, cap, "call");
                try {
                    const value = onGetTotalPlaytime ? Number(onGetTotalPlaytime()) : 0;
                    return Number.isFinite(value) && value > 0 ? value : 0;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSavePlaytime: async (id: string) => {
                const cap = "game.getSavePlaytime";
                emitHostCall(emit, cap, "call");
                try {
                    const saveId = normalizeGameSaveId(id);
                    if (!onGetSavePlaytime) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    return normalizeSaveRecordPlaytime(await onGetSavePlaytime(saveId));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSaveTimes: async (id: string) => {
                const cap = "game.getSaveTimes";
                emitHostCall(emit, cap, "call");
                try {
                    const saveId = normalizeGameSaveId(id);
                    if (!onGetSaveTimes) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    return normalizeSaveRecordTimes(await onGetSaveTimes(saveId));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSaveLine: async (id: string) => {
                const cap = "game.getSaveLine";
                emitHostCall(emit, cap, "call");
                try {
                    const saveId = normalizeGameSaveId(id);
                    if (!onGetSaveLine) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    return normalizeSaveRecordLine(await onGetSaveLine(saveId));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSaveStory: async (id: string) => {
                const cap = "game.getSaveStory";
                emitHostCall(emit, cap, "call");
                try {
                    const saveId = normalizeGameSaveId(id);
                    if (!onGetSaveStory) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    return normalizeSaveRecordStory(await onGetSaveStory(saveId));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSavePreview: async (id: string) => {
                const cap = "game.getSavePreview";
                emitHostCall(emit, cap, "call");
                try {
                    const saveId = normalizeGameSaveId(id);
                    if (!onGetSavePreview) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    return normalizeBlueprintImageAssetValue(await onGetSavePreview(saveId));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            writeAutoSave: () =>
                scope.observeMutation("save", translate("blueprint.node.autoSave"), async () => {
                    const cap = "game.writeAutoSave";
                    emitHostCall(emit, cap, "call");
                    try {
                        if (!onWriteAutoSave) {
                            throw new Error(translate("blueprint.runtimeError.needsSaves"));
                        }
                        await onWriteAutoSave();
                    } finally {
                        emitHostCall(emit, cap, "return");
                    }
                }),
            listAutoSaves: async () => {
                const cap = "game.listAutoSaves";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onListAutoSaves) {
                        throw new Error(translate("blueprint.runtimeError.needsSaves"));
                    }
                    return normalizeAutoSaveEntries(await onListAutoSaves());
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getHistory: async () => {
                const cap = "game.getHistory";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onGetHistory) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.getHistory") }));
                    }
                    return normalizeBlueprintGameHistory(await onGetHistory());
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getFuture: async () => {
                const cap = "game.getFuture";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onGetFuture) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.getFutureHistory") }));
                    }
                    return normalizeBlueprintGameHistory(await onGetFuture());
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            restoreHistory: async (id?: string) => {
                const cap = "game.restoreHistory";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onRestoreHistory) {
                        // One capability, two nodes: an entry to go back to is Restore From
                        // History, none is Undo Last History Entry.
                        throw new Error(translate("blueprint.runtimeError.needsGame", {
                            node: translate(String(id ?? "").trim()
                                ? "blueprint.node.restoreFromHistory"
                                : "blueprint.node.undoLastHistoryEntry"),
                        }));
                    }
                    const safeId = String(id ?? "").trim();
                    await onRestoreHistory(safeId ? safeId : undefined);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            redoHistory: async () => {
                const cap = "game.redoHistory";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onRedoHistory) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.redoNextHistoryEntry") }));
                    }
                    await onRedoHistory();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            canUndoHistory: () => {
                const cap = "game.canUndoHistory";
                emitHostCall(emit, cap, "call");
                try {
                    return onCanUndoHistory ? onCanUndoHistory() === true : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            canRedoHistory: () => {
                const cap = "game.canRedoHistory";
                emitHostCall(emit, cap, "call");
                try {
                    return onCanRedoHistory ? onCanRedoHistory() === true : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getNametag: () => {
                const cap = "game.getNametag";
                emitHostCall(emit, cap, "call");
                try {
                    const value = onGetNametag ? onGetNametag() : scope.globalGet(BLUEPRINT_GAME_NAMETAG_STATE_KEY);
                    return normalizeBlueprintNametag(value);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSpeakerAvatar: () => {
                const cap = "game.getSpeakerAvatar";
                emitHostCall(emit, cap, "call");
                try {
                    const value = onGetSpeakerAvatar
                        ? onGetSpeakerAvatar()
                        : scope.globalGet(BLUEPRINT_GAME_SPEAKER_AVATAR_STATE_KEY);
                    return normalizeBlueprintImageAssetValue(value);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSpeakerColor: () => {
                const cap = "game.getSpeakerColor";
                emitHostCall(emit, cap, "call");
                try {
                    const value = onGetSpeakerColor
                        ? onGetSpeakerColor()
                        : scope.globalGet(BLUEPRINT_GAME_SPEAKER_COLOR_STATE_KEY);
                    // `normalizeBlueprintRGBAColor` accepts the record the mirror writes *and* a raw
                    // hex string, and turns null/undefined into the default white.
                    return normalizeBlueprintRGBAColor(value);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            /**
             * The three line-scoped reads below take no host override, unlike every neighbour here.
             * There is nothing for a host to override with: the values come off the engine's own
             * dialog hook, which only `DialogStateBridge` can see, and it is the one component every
             * host renders inside the dialog. Global state is therefore the only source, and reading
             * it directly is what makes the answer identical in Dev Mode and in the story preview.
             */
            isDialogWaiting: () => {
                const cap = "game.isDialogWaiting";
                emitHostCall(emit, cap, "call");
                try {
                    return scope.globalGet(BLUEPRINT_GAME_DIALOG_WAITING_STATE_KEY) === true;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getDialogText: () => {
                const cap = "game.getDialogText";
                emitHostCall(emit, cap, "call");
                try {
                    const value = scope.globalGet(BLUEPRINT_GAME_DIALOG_TEXT_STATE_KEY);
                    // The pin is a non-nullable string, so "no line on screen" is the empty string
                    // rather than an absent value a downstream text node would render as "undefined".
                    return typeof value === "string" ? value : "";
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isNarrator: () => {
                const cap = "game.isNarrator";
                emitHostCall(emit, cap, "call");
                try {
                    return scope.globalGet(BLUEPRINT_GAME_DIALOG_NARRATOR_STATE_KEY) === true;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getCharacter: (characterId: string) => {
                const cap = "game.getCharacter";
                emitHostCall(emit, cap, "call");
                try {
                    const id = String(characterId ?? "").trim();
                    if (!id) {
                        return null;
                    }
                    if (onGetCharacter) {
                        return normalizeBlueprintCharacterInfo(onGetCharacter(id));
                    }
                    return findBlueprintCharacterInfo(scope.globalGet(BLUEPRINT_GAME_CHARACTERS_STATE_KEY), id);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getNotifications: () => {
                const cap = "game.getNotifications";
                emitHostCall(emit, cap, "call");
                try {
                    const value = onGetNotifications
                        ? onGetNotifications()
                        : scope.globalGet(BLUEPRINT_GAME_NOTIFICATIONS_STATE_KEY);
                    return normalizeBlueprintGameNotifications(value);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            postNotification: (message: string, durationSeconds?: number) => {
                const cap = "game.postNotification";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onPostNotification) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.postNotification") }));
                    }
                    // The engine counts in milliseconds; a node counts in seconds, like every other
                    // duration an author types. Undefined passes through so the engine's own default
                    // applies, rather than a copy of it here that could drift.
                    const durationMs = durationSeconds === undefined ? undefined : Math.round(durationSeconds * 1000);
                    onPostNotification(String(message), durationMs);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getChoiceCount: () => {
                const cap = "game.getChoiceCount";
                emitHostCall(emit, cap, "call");
                try {
                    const value = onGetChoiceCount
                        ? onGetChoiceCount()
                        : scope.globalGet(BLUEPRINT_GAME_CHOICE_COUNT_STATE_KEY);
                    return normalizeBlueprintChoiceCount(value);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isNvlMode: () => {
                const cap = "game.isNvlMode";
                emitHostCall(emit, cap, "call");
                try {
                    const value = onIsNvlMode
                        ? onIsNvlMode()
                        : scope.globalGet(BLUEPRINT_GAME_NVL_MODE_STATE_KEY);
                    return value === true;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isCurrentTextRead: () => {
                const cap = "game.isCurrentTextRead";
                emitHostCall(emit, cap, "call");
                try {
                    const value = onIsCurrentTextRead
                        ? onIsCurrentTextRead()
                        : scope.globalGet(BLUEPRINT_GAME_TEXT_READ_STATE_KEY);
                    return value === true;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isTextRead: (textId: string) => {
                const cap = "game.isTextRead";
                emitHostCall(emit, cap, "call");
                try {
                    return onIsTextRead ? onIsTextRead(textId) : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            clearTextRead: async () => {
                const cap = "game.clearTextRead";
                emitHostCall(emit, cap, "call");
                try {
                    if (onClearTextRead) {
                        await onClearTextRead();
                        return;
                    }
                    // No tracker installed (e.g. story preview): wipe the record
                    // directly and drop the mirrored flag.
                    await scope.persistenceSet(BLUEPRINT_TEXT_READ_PERSISTENCE_KEY, []);
                    scope.globalSet(BLUEPRINT_GAME_TEXT_READ_STATE_KEY, false);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isSceneVisited: (sceneId: string) => {
                const cap = "game.isSceneVisited";
                emitHostCall(emit, cap, "call");
                try {
                    // No running story is "nothing visited", not an error: a main menu asking
                    // whether a route is unlocked must render, and the honest answer there is false.
                    return onIsSceneVisited ? onIsSceneVisited(sceneId) : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isOptionPicked: (optionId: string) => {
                const cap = "game.isOptionPicked";
                emitHostCall(emit, cap, "call");
                try {
                    return onIsOptionPicked ? onIsOptionPicked(optionId) : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getSavedVariable: (variableId: string) => {
                const cap = "game.getSavedVariable";
                emitHostCall(emit, cap, "call");
                try {
                    // Same bargain as `isSceneVisited`: no running story is an answer, not an
                    // error, because the screens that ask this have to lay out before any game
                    // exists. Unlike that one the answer cannot be folded into the value, so the
                    // caller is handed `found` and decides.
                    return onGetSavedVariable
                        ? onGetSavedVariable(variableId)
                        : { value: null, found: false };
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setSavedVariable: (variableId: string, value: unknown) => {
                const cap = "game.setSavedVariable";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onSetSavedVariable) {
                        // Not the bargain `isSceneVisited` and the read take. Those answer while a
                        // title screen lays out; this one is a button doing what the player asked,
                        // and a write with nothing to write into has to say so.
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.setSavedVar") }));
                    }
                    onSetSavedVariable(variableId, value);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            clearVisited: () => {
                const cap = "game.clearVisited";
                emitHostCall(emit, cap, "call");
                try {
                    onClearVisited?.();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isEndingReached: (endingId: string) => {
                const cap = "game.isEndingReached";
                emitHostCall(emit, cap, "call");
                try {
                    // No record reachable is "not reached", not an error: an endings screen opened
                    // in the editor preview must still lay out, and locked is the honest answer.
                    return onIsEndingReached ? onIsEndingReached(endingId) : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isDlcInstalled: (dlcId: string) => {
                const cap = "game.isDlcInstalled";
                emitHostCall(emit, cap, "call");
                try {
                    // Nothing to ask is "not installed", not an error: a menu previewed in the
                    // editor still has to lay out, and hiding the entrance is the honest answer.
                    return onIsDlcInstalled ? onIsDlcInstalled(dlcId) : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            listEndings: (storyId: string) => {
                const cap = "game.listEndings";
                emitHostCall(emit, cap, "call");
                try {
                    return onListEndings ? onListEndings(storyId) : [];
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            clearEndingState: async (endingId: string) => {
                const cap = "game.clearEndingState";
                emitHostCall(emit, cap, "call");
                try {
                    await onClearEndingState?.(endingId);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            clearEndings: async () => {
                const cap = "game.clearEndings";
                emitHostCall(emit, cap, "call");
                try {
                    await onClearEndings?.();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            choose: async (index: number) => {
                const cap = "game.choose";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onSelectChoice) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.selectChoice") }));
                    }
                    await onSelectChoice(index);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            next: async () => {
                const cap = "game.next";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onNext) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.next") }));
                    }
                    await onNext();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            skip: async () => {
                const cap = "game.skip";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onSkip) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.skip") }));
                    }
                    await onSkip();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            showDialog: async () => {
                const cap = "game.showDialog";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onShowDialog) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.showDialog") }));
                    }
                    await onShowDialog();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            hideDialog: async () => {
                const cap = "game.hideDialog";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onHideDialog) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.hideDialog") }));
                    }
                    await onHideDialog();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            toggleDialogDisplay: async () => {
                const cap = "game.toggleDialogDisplay";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onToggleDialogDisplay) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.toggleDialogDisplay") }));
                    }
                    await onToggleDialogDisplay();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setSentenceSpeed: async (cps: number) => {
                const cap = "game.setSentenceSpeed";
                emitHostCall(emit, cap, "call");
                try {
                    const safeCps = normalizeSentenceCps(cps);
                    if (!onSetSentenceSpeed) {
                        throw new Error(translate("blueprint.runtimeError.needsGame", { node: translate("blueprint.node.setSentenceSpeed") }));
                    }
                    await onSetSentenceSpeed(safeCps);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getPreference: (key: BlueprintGamePreferenceKey) => {
                const cap = "game.getPreference";
                emitHostCall(emit, cap, "call");
                try {
                    const safeKey = normalizeGamePreferenceKey(key);
                    if (!onGetGamePreference) {
                        throw new Error(translate("blueprint.runtimeError.needsGameAny"));
                    }
                    return normalizeGamePreferenceValue(
                        safeKey,
                        onGetGamePreference(safeKey),
                    );
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setPreference: async (key: BlueprintGamePreferenceKey, value: BlueprintGamePreferenceValue) => {
                const cap = "game.setPreference";
                emitHostCall(emit, cap, "call");
                try {
                    const safeKey = normalizeGamePreferenceKey(key);
                    const safeValue = normalizeGamePreferenceValue(safeKey, value);
                    if (!onSetGamePreference) {
                        throw new Error(translate("blueprint.runtimeError.needsGameAny"));
                    }
                    await onSetGamePreference(safeKey, safeValue);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        sound: {
            /**
             * Absent backend = no running game (editor preview). A warned no-op
             * beats throwing: the author is looking at layout, not listening.
             */
            play: async (input: BlueprintSoundPlayInput) => {
                const cap = "sound.play";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onPlaySound) {
                        return null;
                    }
                    return await onPlaySound(input) ?? null;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            stop: async (handle: BlueprintSoundHandle | null, fadeMs = 0) => {
                const cap = "sound.stop";
                emitHostCall(emit, cap, "call");
                try {
                    await onStopSound?.(handle, Math.max(0, fadeMs));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            pause: async (handle: BlueprintSoundHandle) => {
                const cap = "sound.pause";
                emitHostCall(emit, cap, "call");
                try {
                    await onPauseSound?.(handle);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            resume: async (handle: BlueprintSoundHandle) => {
                const cap = "sound.resume";
                emitHostCall(emit, cap, "call");
                try {
                    await onResumeSound?.(handle);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setVolume: async (handle: BlueprintSoundHandle, volume: number, fadeMs = 0) => {
                const cap = "sound.setVolume";
                emitHostCall(emit, cap, "call");
                try {
                    // Clamped, not rejected: a slider bound to the wrong range asking for 1.2 means
                    // "as loud as it goes", and a dead control is the worse answer.
                    const safeVolume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
                    await onSetSoundVolume?.(handle, safeVolume, Math.max(0, fadeMs));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            seek: async (handle: BlueprintSoundHandle, timeMs: number) => {
                const cap = "sound.seek";
                emitHostCall(emit, cap, "call");
                try {
                    await onSeekSound?.(handle, Number.isFinite(timeMs) ? Math.max(0, timeMs) : 0);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setPageMusic: async (request: BlueprintPageMusicRequest) => {
                const cap = "sound.setPageMusic";
                emitHostCall(emit, cap, "call");
                try {
                    const safe: BlueprintPageMusicRequest = request.kind === "play"
                        ? {
                            ...request,
                            ...(request.volume !== undefined
                                ? { volume: Number.isFinite(request.volume) ? Math.min(1, Math.max(0, request.volume)) : 1 }
                                : {}),
                            ...(request.fadeMs !== undefined ? { fadeMs: Math.max(0, request.fadeMs) } : {}),
                        }
                        : { kind: "stop", ...(request.fadeMs !== undefined ? { fadeMs: Math.max(0, request.fadeMs) } : {}) };
                    if (onSetPageMusic && onSetPageMusic(stateScopeId, safe) === false) {
                        // Not an error: a menu page opened over the running game and over the title is
                        // the same page, and its graph has to survive being opened either way.
                        emit({
                            type: "devtools.log",
                            level: "warn",
                            message: translate("blueprint.runtimeError.pageMusicInGame", {
                                node: translate(request.kind === "play" ? "blueprint.node.playPageMusic" : "blueprint.node.stopPageMusic"),
                            }),
                        });
                    }
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isPlaying: (handle: BlueprintSoundHandle) => {
                const cap = "sound.isPlaying";
                emitHostCall(emit, cap, "call");
                try {
                    return onIsSoundPlaying?.(handle) ?? false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            /**
             * Deliberately not instrumented with `emitHostCall`: this runs on every render of every
             * video widget and on every slider tick, and a debug event per read would drown the
             * blueprint event stream in noise that describes nothing an author did.
             */
            resolveElementVolume: input => {
                const tracks = audioTracks && audioTracks.length > 0 ? audioTracks : BUILTIN_AUDIO_TRACKS;
                const track = resolveAudioTrack(tracks, input.audioTrackId, "sound");
                const playback = resolveAudioTrackPlayback(track, { volume: input.volume });
                // The whole chain, not one channel: with a bus tree a clip on `voice/alice` is
                // attenuated by `alice`, then by `voice`, then by the player's Voice slider, then by
                // master. Reading a single channel's preference - which is what this did when a
                // track was a preset on one of three fixed channels - would leave every bus the
                // author invented inaudible to the element.
                //
                // The host's output gate multiplies in here and nowhere else on this path: an
                // element outside the engine's audio graph gets by arithmetic what every other
                // sound gets from a gain node. See `onGetAudioOutputGain`.
                const gate = onGetAudioOutputGain ? onGetAudioOutputGain() : 1;
                const gain = Number.isFinite(gate) ? Math.min(1, Math.max(0, gate)) : 1;
                return resolveMixedElementVolume(playback, tracks, readMixPreferences(onGetGamePreference)) * gain;
            },
            subscribeMixerChanges: listener => onSubscribeGamePreferences?.(listener) ?? (() => undefined),
            getTrackVolume: (trackId: string) => {
                const cap = "sound.getTrackVolume";
                emitHostCall(emit, cap, "call");
                try {
                    return onGetTrackVolume?.(String(trackId ?? "").trim()) ?? 1;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            setTrackVolume: async (trackId: string, volume: number) => {
                const cap = "sound.setTrackVolume";
                emitHostCall(emit, cap, "call");
                try {
                    // Clamped rather than rejected, exactly as `setVolume` above: a slider bound to
                    // the wrong range asking for 1.2 means "as loud as it goes", and the engine's
                    // own bus gain clamps to 0..1 anyway.
                    const safeVolume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
                    await onSetTrackVolume?.(String(trackId ?? "").trim(), safeVolume);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        network: {
            fetch: async (request: BlueprintNetworkFetchRequest) => {
                const cap = "network.fetch";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onNetworkFetch) {
                        // No backend = nowhere to send it (editor preview, story preview). Reported as
                        // a `networkError` rather than thrown, so a Page being previewed in Studio
                        // still lays out and the author's own error branch is what runs.
                        return {
                            outcome: "networkError" as const,
                            status: 0,
                            body: null,
                            error: "Network is not available here. Run the project in Dev Mode to make requests.",
                        };
                    }
                    return await onNetworkFetch(request);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        input: {
            isActionHeld: (actionId: string) => {
                const cap = "input.isActionHeld";
                emitHostCall(emit, cap, "call");
                try {
                    return readInputActionHeld(document, activeSurfaceId, String(actionId ?? ""));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getDevice: () => {
                const cap = "input.getDevice";
                emitHostCall(emit, cap, "call");
                try {
                    return readCurrentInputDevice();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isGamepadConnected: () => {
                const cap = "input.isGamepadConnected";
                emitHostCall(emit, cap, "call");
                try {
                    return isGamepadConnected();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            isGamepadButtonHeld: (button: string) => {
                const cap = "input.isGamepadButtonHeld";
                emitHostCall(emit, cap, "call");
                try {
                    const name = formatBlueprintGamepadButton(button);
                    return name ? isGamepadButtonHeld(name) : false;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            getGamepadAxis: (axis: string) => {
                const cap = "input.getGamepadAxis";
                emitHostCall(emit, cap, "call");
                try {
                    const name = formatBlueprintGamepadAxis(axis);
                    return name ? getGamepadAxis(name) : 0;
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        // Shared by both pointer entry points so the surface-to-window conversion, and the answer
        // given when there is no backend, exist once.
        pointer: {
            moveToElementCenter: async (elementId: string, options?: BlueprintPointerMoveOptions) => {
                const cap = "pointer.moveToElementCenter";
                emitHostCall(emit, cap, "call");
                try {
                    requireDocumentElement(document, elementId);
                    // Measured by address: the button in the row the graph is running in, not the
                    // first copy of it the page happens to hold.
                    const measured = measureElementSurfaceRect(
                        elementId,
                        surfaceId => document.surfaces.find(surface => surface.id === surfaceId)?.designSize ?? null,
                    );
                    if (!measured) {
                        return {
                            outcome: "failed" as const,
                            error: "That widget is not on screen, so it has no centre to move to.",
                        };
                    }
                    return await movePointerTo(measured.surfaceId, blueprintRectCenter(measured.rect), options);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            moveTo: async (
                surfaceId: string | null,
                point: BlueprintVector2D,
                options?: BlueprintPointerMoveOptions,
            ) => {
                const cap = "pointer.moveTo";
                emitHostCall(emit, cap, "call");
                try {
                    return await movePointerTo(surfaceId ?? activeSurfaceId, point, options);
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        progress: {
            export: async () => {
                const cap = "progress.export";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onExportProgress) {
                        // No backend = nowhere to write it (editor preview, story preview). Reported
                        // as a result rather than thrown, for the reason Open Link does the same.
                        return {
                            outcome: "failed" as const,
                            error: "Progress cannot be written here. Run the project in Dev Mode to carry it.",
                        };
                    }
                    return await onExportProgress();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
            import: async () => {
                const cap = "progress.import";
                emitHostCall(emit, cap, "call");
                try {
                    if (!onImportProgress) {
                        // `failed`, deliberately not `missing`: missing is a fact about the player
                        // (nobody has exported), this is a fact about where the graph is running,
                        // and an author who wired `missing` to "start a new game" must not be sent
                        // down it by an environment that simply cannot look.
                        return {
                            outcome: "failed" as const,
                            sceneId: "",
                            error: "Progress cannot be read here. Run the project in Dev Mode to carry it.",
                        };
                    }
                    return await onImportProgress();
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        storage: {
            durability: async () => {
                const cap = "storage.durability";
                emitHostCall(emit, cap, "call");
                try {
                    // No backend = nowhere real is being written (editor preview, story preview),
                    // and "this cannot be answered here" is exactly what `unknown` says.
                    return await (onStorageDurability?.() ?? Promise.resolve("unknown" as const));
                } finally {
                    emitHostCall(emit, cap, "return");
                }
            },
        },
        devtools: createBlueprintDevtoolsApi(emit),
    };
}
