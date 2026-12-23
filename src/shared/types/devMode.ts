import type { CharacterFrameSequence } from "./character/frameSequence";
import type { CharacterBehaviours } from "../story/characterBehaviours";
import type { BlueprintDebugEvent } from "./blueprint/debug";
import type { BlueprintDiagnostic, BlueprintDocument } from "./blueprint/document";
import type { BrandColor } from "./brand";
import type { WindowConfiguration } from "./appWindow";
import type { LetterboxConfiguration } from "./letterbox";
import type { DialogueConfiguration } from "./dialogue";
import type { PreloadConfiguration } from "./preload";
import type { ProjectFontEntry } from "./typography";
import type { PersistentVariableRuntimeTable, SavedVariableRuntimeTable } from "./variables/registry";
import type { GameLocalizationBundle, LanguageChangeConfiguration } from "./localization";
import type { PlayerPreferences } from "./preference";
import type { AutoSaveConfiguration } from "./saves";
import type { SaveCompatibilityConfiguration } from "./saveCompatibility";
import type { SaveSchemaRuntimeTable } from "./saveSchema";
import type { GameVoiceBundle } from "./voice";
import type { VfxConfiguration } from "./vfx";
import type { GameAudioBundle } from "./audio";
import type { GameRuntimeViewportConfig } from "./gameRuntime";
import type { UIDocument } from "./ui-editor/document";
import type { UIGraphDocument } from "./ui-editor/graph";
import type { UISurfaceId } from "./ui-editor/document";
import type { StoryAnimationAsset, StoryAnimationAssetId, StoryAssetVariants, StoryDocument, StoryId, StoryLibraryIndex, StoryLiteralValue, StoryTransformProps } from "./story";

export type DevModeEntry =
    | {
          kind: "surface";
          /**
           * The page to open on. Absent means the project's entry page, read from the interface
           * document in the bundle the window loads - what the top bar's Run asks for. The surface
           * editor's own launch button names the page it is showing.
           */
          surfaceId?: UISurfaceId;
          /**
           * Safe-area device preset id to open the window with; omitted / `null` = no overlay.
           *
           * Only the UI Surface editor's canvas launch button sets this. Launching from the top bar
           * is "run it the way a player gets it", so it deliberately carries no design aid. This is
           * the window's *initial* value only: the Interface panel can change it for the rest of the
           * session and nothing is ever written back to the project or to Studio settings.
           */
          safeAreaId?: string | null;
          /**
           * The project's `app.mobile.orientation`, so the window resolves a device inset onto the
           * same edge the editor did. Unlike `safeAreaId` this is not a design aid but plain
           * project context, so BOTH launch paths send it — the Interface panel's picker has to be
           * able to answer correctly in a window the top bar opened.
           */
          mobileOrientation?: "landscape" | "portrait" | "auto";
          /**
           * The project's `app.mobile` stage fit + crop anchor. Sent by BOTH launch paths, unlike
           * `safeAreaId`: cropping is what the game really does on a phone, not a design aid, and a
           * Dev Mode window that letterboxed while the shipped build cropped would be a preview of
           * something nobody plays.
           */
          viewport?: GameRuntimeViewportConfig;
      }
    | {
          kind: "story";
          storyId: StoryId;
          sceneId: string;
          /** Row to enter the game at; omitted = the scene start. */
          blockId?: string;
          /** Scene Snapshot whose variable values seed the launch (Phase 2). */
          snapshotId?: string;
          /** Legacy source-locator fields; unused by the current boot path. */
          scriptId?: string;
          filePath?: string;
          line?: number;
          checkpointId?: string;
      }
    | {
          kind: "extension";
          extensionId: string;
          payload?: Record<string, unknown>;
      };

export type DevModeStatus =
    | "idle"
    | "starting"
    | "compiling"
    | "running"
    | "reloading"
    | "error"
    | "stopping";

/**
 * What an agent's play-test asks of a running Dev Mode game (`playtest_advance`, `playtest_screenshot`).
 *
 * Carried workspace → main → the Dev Mode window, which acts through the same test controls a
 * driven standalone run uses (`GameAppTestControls`): an advance is the click a player makes, a
 * choice goes through the choice runtime, and a capture is the engine's own picture of its stage.
 */
/** Which picture `playtest_screenshot` takes; see {@link DevModeAgentAction}. */
export type DevModeCaptureView = "screen" | "stage";

export type DevModeAgentAction =
    /**
     * `screen` (the default) is what the player sees: the stage with every page and layer open over
     * it (a backlog, settings opened in game, a Confirm dialog), photographed from the window's pixels
     * cropped to the game's box. `stage` is the engine's own picture of its stage alone - the scene and
     * the Game UI on it, without pages - which is what a save's thumbnail shows.
     */
    | { kind: "capture"; view?: DevModeCaptureView }
    /**
     * Where the game is, without acting on it. With `settle`, first wait (bounded) for a line or a
     * menu to come up, and let a line still typing finish - clicking once to complete it when it
     * takes longer than a reader would wait - so what the agent looks at next is a whole line.
     */
    | {
          kind: "state";
          settle?: boolean;
          /**
           * Take this read as the point from which endings count: a launch reads it before it starts
           * the game, so an ending the new run reaches before the agent's first advance is reported
           * by that advance.
           */
          baseline?: boolean;
          /** Also read the saved and persistent variables as the running game holds them. */
          variables?: boolean;
      }
    /**
     * Read on `steps` lines. One step is one line: the click on a line shown in full that moves
     * the game on, then a wait for the game to come to rest - on the next line, finished typing
     * (one more click completes it when it runs long), a menu, or out of the story. A click that
     * would only have completed a line never counts as one, and neither does a row with no line.
     *
     * `choice` is 1-based and counts the options as the player sees them - an option hidden by its
     * condition is not counted. When given, it is picked first and counts as one step.
     */
    | { kind: "advance"; steps: number; choice?: number }
    /**
     * Point at an element of the interface on screen and click it, or rest the pointer on it.
     *
     * The element is found among the elements drawn right now - a page, a layer over it, the Game UI
     * on the stage - and the press lands where a player's would: at a point inside its box, on
     * whatever is on top there. One covered by something else is refused, naming what covers it.
     */
    | {
          kind: "pointer";
          gesture: DevModeAgentPointerGesture;
          /** By id, by its path of names (`Title / Menu / Start`), by a name unique on screen, or by its words. */
          element: string;
          /** The page, layer or Game UI surface it is on, by name or id. Narrows the search. */
          surface?: string;
          /** Which drawing, 1-based in screen order, when the element is drawn more than once (list rows). */
          index?: number;
          /** Where in its box, as shares of its width and height from the top-left; the centre when absent. */
          at?: { x: number; y: number };
      }
    /**
     * Press a key the way a player's keyboard does - through the game's own key handling, so the
     * input actions bound to it and the focus navigation answer it - or a pointer gesture that names
     * no element (`rightClick`, `wheelUp`, `wheelDown`, aimed at the middle of the game).
     */
    | {
          kind: "key";
          key: string;
          shift?: boolean;
          ctrl?: boolean;
          alt?: boolean;
          meta?: boolean;
          /** Keep the key down this long before letting go - a held skip key, a long press. */
          holdMs?: number;
      };

export type DevModeAgentPointerGesture = "click" | "hover";

/** The named keys `DevModeAgentAction.key` takes, besides a single letter or digit. */
export const DEV_MODE_AGENT_KEYS = [
    "Escape", "Enter", "Space", "Tab", "Backspace",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    "PageUp", "PageDown", "Home", "End",
    "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
    "Control", "Shift", "Alt", "Meta",
] as const;

/** The pointer gestures `DevModeAgentAction.key` takes, which aim at the middle of the game. */
export const DEV_MODE_AGENT_POINTER_KEYS = ["rightClick", "wheelUp", "wheelDown"] as const;

/** The line on the game's dialogue box, as an agent is told it. */
export type DevModeAgentLine = {
    /** Who says it, by the name the box shows; null for narration. */
    speaker: string | null;
    /** The whole line, whatever the typewriter has revealed of it so far. */
    text: string;
    /** Whether the line is shown in full (the typewriter has finished). */
    complete: boolean;
};

/**
 * Where a Dev Mode game is, as far as an agent's play-test can read it.
 *
 * The line comes from the engine's own dialog state and line announcements, so it reads the same
 * whichever box draws it; `line: null` in a story means no line is on screen (between two lines).
 */
export type DevModeAgentGameState = {
    /** The game can be driven. False while the window is still starting. */
    ready: boolean;
    /** A story has been entered. False while a page such as the title is all there is. */
    inGame: boolean;
    /**
     * How many times a story has been entered in this window. Rises with every start, restart and
     * load, which is how a launch tells the game it asked for from the one it replaced.
     */
    entries: number;
    line: DevModeAgentLine | null;
    /** The choice menu on the stage, options in screen order (1-based for `choice`), or null. */
    choices: { text: string; disabled: boolean }[] | null;
    /** The page showing by name (the title, an ending page) when no story is; null in a story. */
    page: string | null;
    /** The story is stopped on a `/wait click` row, waiting for a click with no line on screen. */
    waitingForClick?: boolean;
    /** The story is holding on a timed `/wait` or a `/video` by itself, with no line on screen. */
    pausedBy?: { kind: "timed"; ms: number } | { kind: "video" };
};

/**
 * One error or warning the Dev Mode window has reported in this run - what its issue strip counts
 * ("0 errors · 20 warnings") and its Issues panel lists - as an agent is told it.
 */
export type DevModeAgentIssue = {
    level: "error" | "warning";
    message: string;
    /** Where in the story, when it was pinned to a row. */
    story?: string;
    scene?: string;
    /** 1-based row in the scene, as the story editor and `playtest_start {row}` number them. */
    row?: number;
    /** The page or Game UI it happened on, for an interface failure. */
    surface?: string;
    plugin?: string;
};

export type DevModeAgentResult =
    | {
          kind: "capture";
          /** A PNG data URL. Empty when main is to photograph the window (see `rect`). */
          png: string;
          /**
           * `screen` is the window's pixels cropped to the game's box: stage, pages and layers, as
           * the player sees them. `engine` is the engine's stage capture: the scene and the Game UI
           * on it. `window` is the whole window, taken by main when there was neither (no game box).
           */
          source: "engine" | "window" | "screen";
          /**
           * The game's box in the window, in CSS pixels, for main to crop its capture to. Sent with
           * an empty `png`.
           */
          rect?: { x: number; y: number; width: number; height: number };
      }
    | {
          kind: "state";
          state: DevModeAgentGameState;
          issues?: DevModeAgentIssue[];
          /** With `variables`: each saved and persistent variable and its value now. */
          variables?: { scope: "saved" | "persistent"; id: string; name: string; value: unknown }[];
      }
    | {
          kind: "advance";
          advanced: number;
          error?: string;
          /** An `/ending` row ran during the advance: its display name, or null for an unnamed one. */
          ending?: { name: string | null };
          /** Pages that opened or closed (a `/page` row) and variables that changed, one phrase each. */
          changed?: string[];
          state?: DevModeAgentGameState;
          issues?: DevModeAgentIssue[];
      }
    | {
          kind: "input";
          /** What was done, as a sentence: `Clicked "Start" on the "Title" page.` */
          did: string;
          /** The surfaces drawn after the act, by name, bottom first: pages, layers, the Game UI. */
          surfaces: string[];
          /** What differs from before the act, one phrase each; empty when nothing visible changed. */
          changed: string[];
          state: DevModeAgentGameState;
          issues?: DevModeAgentIssue[];
      };

/**
 * How long the Dev Mode window has to carry out each play-test action, in milliseconds. The
 * window enforces these itself and answers with the reason; main waits
 * {@link DEV_MODE_AGENT_ANSWER_GRACE_MS} longer, so a window that answers nothing at all is told
 * apart from one that answered "this took too long".
 *
 * All of them well inside the 180 s an agent's `playtest_*` call is given end to end.
 */
export const DEV_MODE_AGENT_BUDGET_MS = {
    capture: 10_000,
    state: 12_000,
    advance: 120_000,
    // Room for a graph the act started to finish (`inputGraphMaxMs`), and for a held key.
    pointer: 15_000,
    key: 25_000,
} as const satisfies Record<DevModeAgentAction["kind"], number>;

export const DEV_MODE_AGENT_ANSWER_GRACE_MS = 5_000;

/**
 * How long a Dev Mode session an agent opened may sit with no play-test call before Studio closes it,
 * in milliseconds. The window is hidden while the agent holds it, so a session the agent forgot to
 * stop would otherwise keep a whole game running where nobody can see it.
 */
export const DEV_MODE_AGENT_IDLE_MS = 5 * 60_000;

/**
 * How long an agent-held session stays alive after the author closes its window while the agent
 * still holds it. The window is only hidden, not ended, so the agent can keep working; once the
 * author has dismissed it, though, keep the hidden renderer and GPU surface around for seconds
 * rather than minutes. A play-test call within this grace period puts the normal five-minute idle
 * limit back in place.
 */
export const DEV_MODE_AGENT_HIDDEN_IDLE_MS = 30_000;

/**
 * The `code` a refused play-test action carries (`RequestStatus.code`), so the agent tool can say
 * what to do about it without matching on prose.
 */
export const DevModeAgentErrorCode = {
    /** No Dev Mode session for this project, or its window has closed. */
    notRunning: "devmode_not_running",
    /** The window exists but the game in it cannot be driven yet. */
    starting: "devmode_starting",
    /** The window is open and did not answer at all within its budget. */
    noAnswer: "devmode_no_answer",
    /** The engine's stage capture did not finish within its budget. */
    captureTimeout: "devmode_capture_timeout",
    /**
     * A pointer or key act named something the game cannot act on: no such element on screen, more
     * than one, one covered by something else, or a key it does not know. The message lists what is
     * there.
     */
    inputTarget: "devmode_input_target",
    /** The author has a Dev Mode window of their own open; an agent may read it, not act on it. */
    authorSession: "devmode_author_session",
} as const;

export type DevModeConsoleLogLevel = "verbose" | "info" | "success" | "warning" | "error";

export type DevModeConsoleLogPayload = {
    level: DevModeConsoleLogLevel;
    message: string;
    source?: string;
    timestamp?: number;
};

export type DevModeBlueprintDebugEventPayload = {
    projectPath: string;
    event: BlueprintDebugEvent;
};

/** Play-head row forwarded from a Dev Mode window to its project's workspace. */
export type DevModeStoryRowPayload = {
    projectPath: string;
    storyId: string;
    sceneId: string;
    blockId: string;
};

/** The workspace-side story-row highlight, forwarded from Dev Mode (no projectPath on delivery). */
export type DevModeStoryRowHighlight = {
    storyId: string;
    sceneId: string;
    blockId: string;
};

/**
 * "Take me to this row" — a Dev Mode request to open the row in the workspace's story editor.
 *
 * Deliberately a different channel from {@link DevModeStoryRowPayload}, which follows the play head:
 * that one must never open a tab or steal focus (it fires on every action), while this one exists to
 * do exactly that, because the author asked. Same shape, opposite manners.
 */
/**
 * "Send feedback on this moment", from the Dev Mode window.
 *
 * The playtest window does not speak to a Team server - only a workspace does, for a project that
 * uses the sign-in - so the main process takes a picture of the window that asked and hands it, with
 * the row that was playing, to the workspace of the same project, which asks the author what to say.
 */
export type DevModePlaytestFeedbackRequest = {
    projectPath: string;
    row: DevModeStoryRowHighlight | null;
};

/** What the workspace is handed for a playtest note: a picture of the moment and where the story was. */
export type WorkspacePlaytestFeedback = {
    dataUrl: string;
    row: DevModeStoryRowHighlight | null;
};

export type DevModeStoryRowOpenPayload = {
    projectPath: string;
    storyId: string;
    sceneId: string;
    blockId: string;
};

/** The workspace-side "open this row" request, forwarded from Dev Mode (no projectPath on delivery). */
export type DevModeStoryRowOpenRequest = {
    storyId: string;
    sceneId: string;
    blockId: string;
};

export type DevModeCharacterSummary = {
    id: string;
    /** Author-facing display name. Empty when the character is unnamed - never falls back to `id`, which is a UUID. */
    name: string;
    appearance: CharacterAppearanceSummary;
    /** Dialog avatar used when no differential resolves one (speaking off-stage, or nothing baked). */
    defaultAvatarAssetId?: string | null;
    /**
     * The audio bus this character's voice lines play on - a project audio track id, absent when the
     * character sits on the seeded `voice` bus like every character always did.
     *
     * Carried unresolved, exactly as authored: which bus a dangling id degrades to is
     * `resolveAudioTrack`'s answer and depends on the track list the compile is running against, so
     * resolving it here would freeze one answer into the bundle.
     */
    voiceTrackId?: string;
    /**
     * The transform props this character's `enter` rows fall back to, channel by channel - absent
     * when the author set none, which is what every character carried before the field existed.
     *
     * Carried as authored and merged at compile time rather than pre-merged into the rows: which
     * channels a row states is a property of the row, and folding the two together here would leave
     * the bundle unable to say where a number came from - which is exactly what the story inspector
     * has to show.
     */
    entranceTransform?: StoryTransformProps;
    /**
     * The rows this character runs when it starts or stops speaking, sanitized - absent when it has
     * none. Carried as authored and planned at compile time, for the reason the entrance defaults are:
     * which line sets one off is a property of the scene, not of the character.
     */
    behaviours?: CharacterBehaviours;
    /**
     * The author's accent colour for this character, verbatim from the profile (a hex string, e.g.
     * `#40A8C4`) and absent when none is set. Two very different surfaces read it, so it is carried
     * unfiltered and each side decides for itself:
     *
     *  - Studio chrome (the story rows, the Dev Mode timeline) puts it through
     *    `isReadableAccentColor` first, because that chrome renders on both themes' surfaces;
     *  - the runtime nametag takes it as authored — the dialogue box is the author's own art, so
     *    Studio has no standing to call a colour unreadable there.
     */
    color?: string;
    /**
     * What the character's OWN asset set fields resolve to, per locale - today `defaultAvatarAssetId`
     * and nothing else. A pose, a layer and an avatar entry each carry their own; see
     * `@shared/build/characterAssetSets` for why the answers are not gathered into one place.
     */
    assetVariants?: StoryAssetVariants;
};

/**
 * One differential's dialog avatar as the compiler sees it. `baked` present means a derived PNG
 * exists under `resources/characters/avatars/` for this key; `overrideAssetId` is the author's own
 * artwork and wins over it.
 */
export type CharacterAvatarSummaryEntry = {
    baked?: boolean;
    overrideAssetId?: string | null;
    /** What this entry's own asset set resolves to, per locale. See `@shared/build/characterAssetSets`. */
    assetVariants?: StoryAssetVariants;
};

/**
 * A character's appearance as everything outside the character service sees it: the compiler, the
 * story editor's badges, the dev-mode bundle. Ids are what rows store and what the engine receives
 * as tags; `name` is only ever displayed.
 */
export type CharacterAppearanceSummary =
    | {
          kind: "preset";
          poses: {
              sequence?: CharacterFrameSequence;
              id: string;
              name: string;
              assetId: string | null;
              /** What this pose's own asset set resolves to, per locale. */
              assetVariants?: StoryAssetVariants;
          }[];
          defaultPoseId: string | null;
          /** Dialog avatars keyed by pose id. */
          avatars?: Record<string, CharacterAvatarSummaryEntry>;
      }
    | {
          kind: "layered";
          canvas: { width: number; height: number } | null;
          axes: { id: string; name: string; tags: { id: string; name: string }[]; defaultTagId: string | null }[];
          /** Axes the avatar varies with; absent means every axis. */
          avatarAxisIds?: string[];
          /** Dialog avatars keyed by the tag combination (see `characterAvatarKey`). */
          avatars?: Record<string, CharacterAvatarSummaryEntry>;
          /** Bottom to top, matching the stacking order the engine draws. */
          layers: {
              id: string;
              name: string;
              axisId: string | null;
              assetId?: string | null;
              options?: Record<string, string | null>;
              hidden?: boolean;
              /**
               * What this layer's own asset sets resolve to, per locale - covering `assetId` and
               * every entry of `options`, which are the same slot drawn for different tags.
               */
              assetVariants?: StoryAssetVariants;
          }[];
      }
    | {
          /**
           * A box the author's own runtime draws inside. Studio ships no backend and reads none of
           * `options` — see `PuppetAppearance` for why that is a licensing requirement rather than
           * a simplification. No avatar table: a puppet has no authoring-time differentials to key
           * one on, so `defaultAvatarAssetId` is its dialog avatar.
           */
          kind: "puppet";
          /** The model bundle; resolved to its entry-file URL, siblings resolved off it by the engine. */
          assetId: string | null;
          /** Backend name, matching a folder under the project's `runtimes/puppet/`. */
          backend: string;
          /** A sibling of the bundle's declared entry to use instead of it; null = that entry. */
          entry: string | null;
          /** Stage box size in logical pixels; null = the stage size. */
          size: { width: number; height: number } | null;
          /** Handed to the backend verbatim. */
          options: Record<string, unknown>;
          /**
           * The pose the character rests in, in the engine's own `PuppetState` vocabulary — the
           * three values `IPuppetUserConfig` takes as a puppet's *initial* state. Absent when the
           * author set none, and `null` on a field is the absence of a request rather than "leave
           * whatever is there".
           */
          defaultState?: { motion: string | null; expression: string | null; skin: string | null };
      };

export type DevModeStoryLibrary = {
    index: StoryLibraryIndex;
    documents: Record<StoryId, StoryDocument>;
    characters: DevModeCharacterSummary[];
    animations: Record<StoryAnimationAssetId, StoryAnimationAsset>;
    /**
     * `assetId → author-facing asset name`, for the media types a story row can name (image / audio /
     * video). Names only — the bytes travel through the compiler, and this table exists so the Dev
     * Mode debug panel can read a row the way the editor does: `Set background outside_s.jpg` rather
     * than `Set background 4b645b59-1723-4ac9-98ab-e6859b837bef`.
     */
    assetNames: Record<string, string>;
};

export type DevModeStartStoryRequest = {
    storyId: StoryId;
    sceneId: string;
    /** Row-precise "play from here": enter the game pre-posed at this block and play forward. */
    startBlockId?: string;
    /** Scene Snapshot (变量快照) whose variable overrides seed the launch. */
    snapshotId?: string;
    /**
     * Variable values lifted off a running game, laid over the launch's own stage walk.
     *
     * Set only by a hot reload resuming where the player was: the walk reconstructs what the values
     * would be had the story been played from the top down one path, and these are what they
     * actually were. Applied after the walk and after any Scene Snapshot, because they are the later
     * state - re-seeding either over them would rewind the player.
     *
     * Storage keys, the way the compiler names namespace entries, not variable ids. Persistent
     * values are absent by design: they outlive the run, so a reload has nothing to restore.
     */
    resume?: {
        sceneVariables: Record<string, StoryLiteralValue>;
        savedVariables: Record<string, StoryLiteralValue>;
    };
};

export type DevModeBundle = {
    bundleId: string;
    /**
     * The DLC whose content this bundle carries, when the host that asked for it named a selection.
     *
     * Absent when the host named none, which means "everything the project has" - see
     * `DevModeBundleLoadContext.includedDlc`. Empty when it named an empty one, which is the ordinary
     * base build.
     *
     * Written by the assembler because the assembler is what decided, and read by both consumers
     * rather than either of them re-deriving it: the packaged pack states it as `installedDlc`, and
     * a Dev Mode host answers `Is DLC Installed` from it. Two derivations of one fact would be two
     * places for it to be wrong.
     */
    installedDlc?: readonly string[];
    /**
     * The surface to show when the running story falls off the end, resolved for the variant this
     * bundle was assembled as - the same answer the pack compiler writes into a pack.
     *
     * Carried so a Dev Mode session ends where a build ends. Absent, or blank, is a project that
     * named no page: the story stops and the stage stays where it is, which is what every session
     * did before this existed.
     */
    endingSurfaceId?: string;
    revision: number;
    /**
     * How many times an asset file has changed since the session that produced this bundle started.
     *
     * A reload bumps {@link revision} whatever it was about; this only moves when a file under the
     * project's `assets/` directory did. The Dev Mode window resolves the whole asset library to URLs
     * before it compiles a story, which is the most expensive step of a reload, and those URLs stay
     * valid for exactly as long as no asset file moves - a grant token is derived from a file's path,
     * size and modification time. So two bundles carrying the same count can share one pass, and an
     * author editing dialogue does not pay for the library on every save.
     *
     * Absent from a bundle no watched session produced (a build, a preview, a test): those resolve
     * once and never reload, so they have nothing to compare.
     */
    assetRevision?: number;
    timestamp: string;
    ui: {
        uidoc: UIDocument;
        /** UI graph document; instance blueprints live in {@link UIGraphDocument.blueprintDocument} and are mirrored in `localBlueprints`. */
        uigraphs: UIGraphDocument;
        /** Instance {@link BlueprintDocument} (same object as `uigraphs.blueprintDocument`); explicit for Dev Mode consumers. */
        localBlueprints: BlueprintDocument;
        /**
         * Project-level persistent variables (M-VAR registry), baked from `editor/variables.json`.
         * The runtime reads persistent definitions from here, not from `localBlueprints` - the field
         * left the blueprint document when the registry landed. Keyed by variable id (= the node
         * `persistentVariableId`).
         */
        persistentVariables: PersistentVariableRuntimeTable;
        /**
         * Project-level SAVED variables (M-VAR registry), baked from the same
         * `editor/variables.json`. Keyed by variable id, exactly like `persistentVariables`.
         *
         * A separate field rather than a scope filter over one table: the two scopes are backed by
         * different stores - saved values ride the playthrough's save file, persistent values live in
         * app-level host persistence - so a consumer that could reach the wrong one would write player
         * progress into the wrong lifetime.
         *
         * These are only half of "every saved variable": the story's own `/save` declaration rows are
         * the other authoring surface, and the compiler unions the two.
         */
        savedVariables: SavedVariableRuntimeTable;
        /**
         * The author's compiled scripts, by script-layer key (`scriptLayerKey`).
         *
         * A URL rather than the module text, because every host has a Content-Security-Policy and
         * none of them admits a script from `blob:` or `data:` - the shipped runtime's `script-src`
         * carries neither those nor `unsafe-eval`. What each host does admit is a URL it serves, so
         * a compiled script is written to disk and named here, exactly as a plugin's entry is. Dev
         * Mode names it with an absolute `file:` URL; a pack names it relative to its own page.
         *
         * An entry with no `url` failed to compile and carries the reason; its layer does not listen.
         * Only Dev Mode, a preview or a test run carries one of those - a package build refuses
         * instead of shipping it.
         */
        scripts?: Record<string, { scriptRef: string; url?: string; diagnostics?: BlueprintDiagnostic[] }>;
        /**
         * What one save slot carries besides the engine's own record, baked from
         * `editor/save-schema.json`. In pin order, so the write node and the read node grow the same
         * pins in the same sequence from one list.
         *
         * Empty is the normal state for a project that has declared nothing: the save nodes keep
         * their raw `metadata` pin and the runtime writes whatever a graph hands it, exactly as
         * before the schema existed.
         */
        saveSchema: SaveSchemaRuntimeTable;
    };
    story?: StoryDocument;
    storyLibrary?: DevModeStoryLibrary;
    /**
     * Game localization payload (config + per-locale translation tables), assembled
     * from `.nlproj` `app.localization` + `editor/localization/*.json`. Carried by
     * the bundle so Dev Mode and the packaged runtime share one channel. Absent
     * when the project has no localization set up.
     */
    localization?: GameLocalizationBundle;
    /**
     * Game voice payload (config + per-language unit id → asset id tables),
     * assembled from `.nlproj` `app.voice` + `editor/voice/*.json`. Carried by
     * the bundle so Dev Mode and the packaged runtime share one channel; the
     * compiler resolves the asset ids to URLs. Absent when the project has no
     * voice set up.
     */
    voice?: GameVoiceBundle;
    /**
     * Audio payload: the clip regions (in/out/loop points) marked on audio
     * assets, baked from the `assets/assets.metadata.audio.json` shard, plus the
     * project's audio tracks from `editor/audio-tracks.json`.
     *
     * Carried by the bundle so Dev Mode and the packaged runtime share one
     * channel: the story compiler folds a region into the `Sound` it builds and
     * resolves a row's track to (bus, gain, fades), and the blueprint sound
     * family plus the video widget resolve the same way for what a Surface
     * plays. Optional only for bundles that predate the field; every bundle this
     * Studio assembles carries it, with the built-in tracks when the project has
     * no track file.
     */
    audio?: GameAudioBundle;
    /**
     * Automatic saving, baked from `.nlproj` `app.autoSave`. Always present on a
     * freshly assembled bundle; absent only on ones that predate the feature,
     * which the game app reads as "the defaults" (autosaving is on by default).
     */
    autoSave?: AutoSaveConfiguration;
    /**
     * What a save from another build of this game is allowed to do, baked from `.nlproj`
     * `app.saveCompatibility`. Absent on bundles that predate the feature, which every consumer
     * reads as the defaults.
     */
    saveCompatibility?: SaveCompatibilityConfiguration;
    /**
     * What a language change does to a running playthrough, baked from `.nlproj`
     * `app.languageChange`. Absent on bundles that predate the setting, which the game app reads as
     * the default - restart and come back - because that is what those builds already did.
     */
    languageChange?: LanguageChangeConfiguration;
    /**
     * The language a Dev Mode run is shown in, chosen under Language in the workspace's run menu.
     *
     * Takes the place of the player's stored language and of the system-language match for this
     * run only: the game holds it session-only and never writes it to the player's store, so the
     * next run without a choice reads exactly what it would have read before. Always one of
     * {@link localization}'s languages - the main process refuses the run rather than stamp a code
     * the project does not have (see `runLocale.ts`).
     *
     * Absent on every bundle that is not a Dev Mode run - a build, a preview, a test - and on a Dev
     * Mode run with no choice made, which leaves the language to the game as a player would get it.
     */
    runLocale?: string;
    /**
     * The author's dialogue settings, baked from `.nlproj` `app.dialogue`. Absent on bundles that
     * predate the section, which every consumer reads as the engine's own values.
     */
    dialogue?: DialogueConfiguration;
    /**
     * How much of the opening scene has to be warm before the game is shown, baked from `.nlproj`
     * `app.preload`. Absent on bundles that predate the section, which every consumer reads as the
     * engine's own default.
     */
    preload?: PreloadConfiguration;
    /**
     * What the shipped game's window may do, baked from `.nlproj` `app.window`.
     *
     * Read by two halves that must not disagree: the shell opens the window it describes, and the
     * game's own configuration screen offers its scale steps as the list a player chooses from (see
     * the `Get Window Scale Options` node). Carried by the bundle rather than as a pack field of its
     * own so both halves read the one answer.
     *
     * Absent on bundles that predate the section, which every consumer reads as the defaults.
     */
    window?: WindowConfiguration;
    /**
     * What the game shows outside its stage, baked from `.nlproj` `app.letterbox`.
     *
     * Carried by the bundle rather than beside it for two reasons. Dev Mode and the packaged runtime
     * draw the stage frame from the same code, so they read it from the same channel. And the
     * picture's id has to be in the bytes that ship: a package carries the assets its bundle names
     * (`planShippedAssets`), and a picture named only in `.nlproj` would be left out of every build.
     *
     * Absent on bundles that predate the setting, which every consumer reads as black bars.
     */
    letterbox?: LetterboxConfiguration;
    /**
     * The frame rate this project's screen effects are baked at, from `.nlproj` `app.vfx`.
     *
     * Carried by the bundle because the game is what asks for a clip: a `/vfx snow` row is compiled
     * inside the running game, and the id it computes has to be the id the build put in the package.
     * The rate is half of that id (see `weatherBakeDescriptor`), so a bundle without it is a game
     * that asks for a file its own build never made.
     *
     * Absent on bundles that predate the setting, which every consumer reads as 30 - the rate those
     * builds were baked at, so an old bundle and a project that never opened the page agree.
     */
    vfx?: VfxConfiguration;
    /**
     * The author's own version for this build, copied from `.nlproj` `metadata.version`.
     *
     * Stamped into every save this build writes and compared against the stamp on every save it is
     * asked to load. Studio never interprets it - `1.4.0` and `winter-build` are equally valid, and
     * both are compared for equality and nothing else. Blank when the project carries no version.
     */
    gameVersion?: string;
    /**
     * A fingerprint of each story document this build ships, taken at assembly and keyed by story id.
     *
     * The engine hashes the story it is running and stamps that into saves, and that hash cannot
     * answer the question a title screen asks: it has no story mounted. This one travels with the
     * bundle for exactly that reason. Per story rather than per library, so patching one route
     * leaves the saves of players on another alone. See `@shared/utils/storyContentHash`.
     */
    storyHashes?: Record<string, string>;
    /**
     * What the player's settings start at, baked from `.nlproj` `app.preferences`.
     *
     * Always present on a freshly assembled bundle; absent only on ones that
     * predate the feature, which the game app reads as "the engine's own
     * defaults" - i.e. exactly how those bundles already behaved.
     */
    preferences?: PlayerPreferences;
    /**
     * The project's own palette, baked from `editor/brand.json`.
     *
     * Carried by the bundle for the reason localization and audio are: Dev Mode and the packaged
     * runtime are one code path fed by one channel, so a colour that resolves in a preview has to
     * resolve the same way in a shipped game without a second pipeline agreeing to it. And it has
     * to travel *with* the documents rather than be read separately, because a stored colour
     * anywhere in the UI document may be a `nlbrand:<id>` link (see `@shared/brand/brandLink`) -
     * a link is not a colour until there is a palette beside it, and a bundle carrying one without
     * the other is a game whose buttons paint their own fallback.
     *
     * Absent means the bundle predates the feature, which every consumer reads as
     * `BUILTIN_BRAND_COLORS` - the same seed a project that has never opened the Brand surface
     * holds on disk, so an old bundle and a fresh project answer identically. Every bundle this
     * Studio assembles carries it.
     */
    brand?: BrandColor[];
    /**
     * The project's default font stack, baked from `editor/brand.json` beside the palette.
     *
     * Carried for the same reason and read the same way: a widget that names no font of its own is
     * set in this list, so a bundle without it is a game whose text falls back to whatever the host
     * happens to render in - which is what the editor beside it would *not* have shown.
     *
     * Absent means the bundle predates the feature, which every consumer reads as an empty stack -
     * the same state a project that has never chosen a default font holds on disk, so an old bundle
     * and a fresh project answer identically. Every bundle this Studio assembles carries it.
     *
     * The ids in it are ordinary asset references: the packer's sweep sees them, so the fonts a
     * project defaults to ship even though no widget names one.
     */
    fonts?: ProjectFontEntry[];
    scripts?: Record<string, unknown>;
    meta?: Record<string, unknown>;
};
