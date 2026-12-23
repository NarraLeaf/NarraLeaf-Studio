import type { BoundPrivilegedFacade } from "@/lib/app/privilegedFacade";
import { PanelPosition } from "@/apps/workspace/registry/types";
import type { PanelDefinition, EditorTabDefinition } from "@/apps/workspace/registry/types";
import type {
    PluginActionDefinition,
    PluginActionGroup,
    PluginContextService,
    PluginKeybinding,
} from "@/lib/plugins/pluginWhen";
import type {
    StoryPluginActionCreateInput,
    StoryPluginActionParamDef,
    StoryPluginActionRegistration,
} from "@/lib/workspace/services/services";
import type { PluginIdentity } from "@shared/types/pluginPermissions";
import type { NormalizedPluginManifestV2 } from "@shared/types/plugins";
import type {
    BlueprintInspectorParamSelectOption,
    BlueprintNodeDeclaration,
} from "@/lib/ui-editor/blueprint-nodes/types";
import type {
    RuntimeBlueprintNodeContext,
    RuntimeBlueprintNodeExecute,
} from "@/lib/ui-editor/runtime/plugins/runtimePluginApi";
import type {
    PluginWidgetContextMenuContext,
    PluginWidgetDockerBarContext,
    PluginWidgetDocumentApi,
    PluginWidgetEditorStateApi,
    PluginWidgetFloatingToolbarContext,
    PluginWidgetInspectorContext,
    PluginWidgetInspectorData,
    PluginWidgetLayoutSizeFieldContext,
    PluginWidgetModule,
} from "@/lib/plugins/pluginWidgetApi";
import type {
    PluginTextEditorActionDef,
    PluginTextEditorLanguageDef,
    PluginTextEditorPreviewDef,
} from "@/lib/workspace/services/ui/textEditorContributions";
import type { TestDefinition } from "@/lib/testing/types";
import type { PluginAgentToolDef } from "@shared/agent/pluginTools";
import {
    AssetExtensions,
    AssetType,
    type AssetData,
} from "@/lib/workspace/services/assets/assetTypes";
import {
    AssetSource,
    type Asset,
    type AssetGroup,
    type AssetsMap,
} from "@/lib/workspace/services/assets/types";
import { pluginUi } from "./ui";

export type {
    PluginIdentity,
    PluginInstallPermission,
    PluginPermissionRequest,
    PluginPermissionPromptResult,
} from "@shared/types/pluginPermissions";
export type {
    PluginManifestV2,
    NormalizedPluginManifestV2,
    PluginManifestEntries,
    PluginManifestLocalized,
    PluginManifestLocalizedText,
    PluginContributes,
    PluginAgentToolContribution,
    PluginWidgetTextContribution,
    PluginInstallRecord,
    PluginListItem,
    WorkspacePluginDescriptor,
    RuntimePluginDescriptor,
} from "@shared/types/plugins";
export { PanelPosition, AssetExtensions, AssetType, AssetSource };
export type { AssetData, Asset, AssetGroup, AssetsMap };
export type {
    AssetSelectorProps,
    AssetSelectorVirtualGroup,
} from "@/apps/workspace/modules/assets/components/AssetSelector";
export type {
    BlueprintAssetNameFlow,
    BlueprintInspectorParamSelectOption,
    BlueprintNodePinDef,
} from "@/lib/ui-editor/blueprint-nodes/types";
export type {
    PluginInlineTextEffectDef,
    PluginInlineTextEffectParamDef,
} from "@/lib/plugins/inlineTextEffectRegistry";
export type {
    PluginWidgetContextMenuContext,
    PluginWidgetDockerBarContext,
    PluginWidgetDocumentApi,
    PluginWidgetEditorStateApi,
    PluginWidgetFloatingToolbarContext,
    PluginWidgetInspectorContext,
    PluginWidgetInspectorData,
    PluginWidgetLayoutSizeFieldContext,
    PluginWidgetModule,
};

/**
 * What a plugin can learn about a widget type it did not register.
 *
 * The registry itself holds host objects, so what comes back is the answer to the question a plugin
 * can act on - does this type exist, and what is it called - rather than the module behind it.
 */
export type PluginWidgetTypeInfo = {
    type: string;
    displayName: string;
    /** The widget type this one specialises, when it specialises one. */
    extends?: string;
    /** The plugin that contributed it, absent for Studio's own widgets. */
    ownerPluginId?: string;
};

/**
 * A blueprint node as a *plugin* writes it: everything a node declares about itself, with the
 * narrowed execute of `narraleaf-studio/runtime`.
 *
 * Built on `BlueprintNodeDeclaration` rather than on the host's `BlueprintNodeDef`, so the two
 * fields that say *where* a node may appear — `scope` and `requiresHostApi` — are not merely
 * omitted here but unreachable from the published package. `scope` in particular is a list of
 * owner kinds taken from `BlueprintOwnerRef`; publishing it would let a plugin pin an internal
 * union, and every later change to the blueprint model would break plugins that had. Both
 * restrictions are the host's answer, decided by review for the built-in catalogue, and the host
 * drops either one a plugin's compiled JavaScript still carries.
 *
 * The host's own `BlueprintNodeDef.execute` receives a `BehaviorNodeExecutionContext`,
 * which carries `hostAdapter` — and through it every host API: saves, localization,
 * quit. A plugin node reaching that would be exercising powers its manifest never
 * declared and the user never approved. So a plugin's execute gets the very same
 * capability-gated context its runtime entry gets, in both targets: one node module
 * can be shared by the studio and runtime entries, and neither is the privileged one.
 * That is also why `BlueprintNodeExecuteFn`, which names the host context, is not published:
 * nothing a plugin can write would satisfy it.
 *
 * The editor is an environment that backs no game, so the gated domains on
 * `ctx.game` (`saves`, `store`, `state`, …) are absent while a node runs in Studio.
 * Nodes must degrade rather than assume them — the same discipline a plugin already
 * needs for the web export versus the desktop shell.
 */
export type PluginBlueprintNodeDef = BlueprintNodeDeclaration & {
    execute: RuntimeBlueprintNodeExecute;
};

/**
 * The context a {@link PluginBlueprintNodeDef}'s execute receives — `params`,
 * `resolveInput`, the event slot, and the capability-gated `game`. Nothing else:
 * this is the whole of a node's reach.
 *
 * Structurally identical to the runtime entry's `RuntimeBlueprintNodeContext`,
 * re-named rather than re-exported so the two type packages do not collide.
 */
export type PluginBlueprintNodeContext = RuntimeBlueprintNodeContext;

export type {
    AccordionItemProps,
    AccordionProps,
    BaseInputProps,
    ButtonProps,
    ButtonSize,
    ButtonVariant,
    CardProps,
    CardSize,
    CardVariant,
    ContextMenuDef,
    ContextMenuItemDef,
    ContextMenuProps,
    ContextMenuSeparatorDef,
    InputSize,
    InputVariant,
    ModalProps,
    ProgressProps,
    ProgressSize,
    ProgressVariant,
    SelectOption,
    SelectProps,
    SwitchProps,
    SwitchSize,
    SwitchVariant,
} from "@/lib/components/elements";
export type {
    PluginPanelEmptyStateProps,
    PluginPanelHeaderProps,
    PluginPanelRootProps,
    PluginPanelRowProps,
    PluginPanelSectionProps,
    PluginPanelToolbarProps,
    PluginUiKit,
} from "./ui";
export type {
    FreezeGuard,
    FrozenControlProps,
} from "@/apps/workspace/components/ui/freezeGuard";
export type {
    StoryPluginActionCreateInput,
    StoryPluginActionParamDef,
    StoryPluginActionRegistration,
};
export type {
    StoryBlock,
    StoryBlockId,
    StoryBlockKind,
} from "@shared/types/story";
/**
 * Every one of these has to be listed explicitly. The types package is generated with
 * `exportReferencedTypes: false`, so a type that is only reachable *through* another export is
 * emitted without being exported - and silently disappears from `narraleaf-studio/plugin`.
 */
export type {
    PluginTextEditorActionContext,
    PluginTextEditorActionDef,
    PluginTextEditorEncodingId,
    PluginTextEditorLanguageConfiguration,
    PluginTextEditorLanguageDef,
    PluginTextEditorMonarchGrammar,
    PluginTextEditorPreviewDef,
    PluginTextEditorPreviewProps,
} from "@/lib/workspace/services/ui/textEditorContributions";
/**
 * The test protocol, whole. Same rule as the block above and the reason it is
 * spelled out one name at a time: `TestDefinition` alone would publish a type
 * whose `run` parameter a plugin author cannot name.
 *
 * `TEST_PROTOCOL_VERSION` is the compile-time constant a definition compares
 * against. At *runtime* read `app.services.tests.protocolVersion` instead - the
 * host module Studio serves for this specifier re-exports only `definePlugin`
 * and the enums, so a value import of anything else fails to link.
 *
 * See `docs/plugin-test-protocol.md`.
 */
export { TEST_PROTOCOL_VERSION } from "@/lib/testing/types";
export type {
    TestAvailability,
    TestAvailabilityContext,
    TestBooleanParameterDefinition,
    TestCapability,
    TestCategory,
    TestDefinition,
    TestFinding,
    TestFindingSeverity,
    TestGameEvent,
    TestGameExit,
    TestGameExitReason,
    TestGameHandle,
    TestGameLaunchOptions,
    TestGameSession,
    TestId,
    TestLogLevel,
    TestParameterDefinition,
    TestParameterOption,
    TestParameterValue,
    TestParameterValues,
    TestPresentation,
    TestProgress,
    TestProjectHandle,
    TestRunContext,
    TestSceneRef,
    TestSelectParameterDefinition,
    TestStoryRef,
    TestText,
    TestVerdict,
} from "@/lib/testing/types";
/**
 * Where a {@link TestFinding} points. Not a testing type - it is the global-search navigation
 * layer, exported here because `TestFinding.target` is the only way a plugin reaches it and an
 * unnameable field is one an author has to build blind.
 */
export type { SearchJumpTarget } from "@/lib/workspace/services/search/searchIndexModel";

export const ui = pluginUi;

export type {
    PluginAgentJsonSchema,
    PluginAgentToolAnswer,
    PluginAgentToolContext,
    PluginAgentToolDef,
    PluginAgentToolErrorCode,
    PluginAgentToolRefusal,
    PluginAgentToolResult,
} from "@shared/agent/pluginTools";

/**
 * What a plugin may ask main to do beyond the file system (`app.privileged.agent` and
 * `app.privileged.storage`): run an agent, keep a secret, and keep its own documents on this
 * machine.
 *
 * Listed one name at a time, like the block above: the types package is generated with
 * `exportReferencedTypes: false`, so a type that is only reachable *through* another export is
 * emitted without being exported and silently disappears from `narraleaf-studio/plugin`.
 */
export type {
    PluginAgentApprovalNotice,
    PluginAgentToolCall,
    PluginAgentToolCallResult,
    PluginAgentToolsState,
    PluginAgentToolSummary,
    PluginCapability,
    PluginNetworkFrame,
    PluginNetworkRequest,
    PluginNetworkResponse,
    PluginSecretSetRequest,
    PluginSecretSetResult,
    PluginSecretSummary,
    PluginStorageListResult,
    PluginStorageReadResult,
    PluginStorageRef,
    PluginStorageRemoveResult,
    PluginStorageWriteResult,
} from "@shared/types/pluginCapabilities";
/** What a tool call answers, and the pieces a plugin narrows on to read it. */
export type { AgentCallResult, AgentContent, AgentError, AgentErrorCode } from "@shared/agent/protocol";
/** What `app.privileged.agent.network.onFrame` hands back. */
export type { AppEventToken } from "@shared/types/app";
export type { BoundPrivilegedFacade } from "@/lib/app/privilegedFacade";

/**
 * `when` as a plugin writes it, the definitions that carry it, and the keys it reads. Listed one
 * name at a time for the reason given above: a type reachable only through another export is
 * dropped from the generated package.
 */
export type {
    PluginActionDefinition,
    PluginActionGroup,
    PluginActionMenuItem,
    PluginActionSubmenu,
    PluginContextService,
    PluginContextValue,
    PluginKeybinding,
    PluginWhen,
} from "@/lib/plugins/pluginWhen";

export type PluginCleanup = () => void | Promise<void>;

export type PluginSetupResult = void | PluginCleanup;

export type PluginSetup = (app: PluginApp) => PluginSetupResult | Promise<PluginSetupResult>;

export type PluginDefinition = {
    setup: PluginSetup;
};

export type PluginApp = {
    plugin: PluginIdentity;
    manifest: NormalizedPluginManifestV2;
    services: PluginServices;
    privileged: BoundPrivilegedFacade;
};

/** One story in the project, as a plugin panel sees it. */
export type PluginStoryEntry = {
    id: string;
    name: string;
};

/** One scene of a story, in the author's own document order. */
export type PluginSceneEntry = {
    id: string;
    name: string;
    storyId: string;
};

/**
 * A location in the project a plugin can refer to without copying its contents.
 *
 * References are deliberately small: they name what the author pointed at and where it lives, so a
 * panel can show a one-line chip and the model can read the live document through its own tools
 * when it needs the text.
 */
export type PluginReferenceKind =
    | "story"
    | "scene"
    | "line"
    | "surface"
    | "component"
    | "blueprint"
    | "character"
    | "asset"
    | "text";

export type PluginReference = {
    kind: PluginReferenceKind;
    /** The one-line label shown in a chip. */
    name: string;
    /** Stable project-relative locator, e.g. `story:abc/scene:def/line:12`. */
    path?: string;
    /** Secondary context shown only in a picker, never in the one-line chip. */
    subtitle?: string;
    storyId?: string;
    storyName?: string;
    sceneId?: string;
    sceneName?: string;
    blockId?: string;
    lineNumber?: number;
    /** The row's current words, for a line reference. */
    text?: string;
    surfaceId?: string;
    componentId?: string;
    blueprintId?: string;
    characterId?: string;
    assetId?: string;
    assetType?: string;
};

/** One selectable item in the workspace reference picker. */
export type PluginReferenceCandidate = PluginReference & {
    key: string;
};

/**
 * The workspace's reference surface.
 *
 * `list` is the structured project catalogue behind `@`; `active` follows the focused editor tab;
 * `onQuote` receives the core editors' "quote this row" gesture so a panel can open and show it.
 */
export type PluginReferencesService = {
    list(): Promise<PluginReferenceCandidate[]>;
    active(): PluginReference | null;
    onActiveChange(listener: (reference: PluginReference | null) => void): PluginCleanup;
    onQuote(listener: (reference: PluginReference) => void): PluginCleanup;
};

/**
 * One voice line the project has recorded, for a plugin that curates spoken
 * content (a voice EXTRA list). Keyed by `unitId`, which is the story line's
 * `textId` - the same key the translation table and the engine's voiceId use, so
 * a plugin storing the unit id needs no asset id of its own.
 */
export type PluginVoiceUnitEntry = {
    unitId: string;
    /** Voice language this take belongs to. */
    locale: string;
    /** The line as it currently reads, for the author to recognise it. */
    text: string;
    /** Speaker name when the line has one. */
    character: string | null;
    durationSec: number | null;
};

/**
 * Studio's built-in text editor, as a plugin extends it.
 *
 * Studio ships the editor (monaco over a text asset, encodings, autosave) and stops there: no
 * Markdown preview, no lint, no formatter. Those are plugin work, and this is the whole seam for
 * them - a grammar to colour the document, a pane to render it beside the editor, a command to
 * transform it.
 *
 * Two things worth knowing before you register:
 *
 *  - **Nothing is drawn for an empty registry.** The preview toggle and the action buttons appear
 *    in the editor's status bar only while a contribution matches the open document's extension.
 *    A Studio with no such plugin shows no dead controls, so a preview that never appears means
 *    your `extensions` did not match - not that the API is unimplemented.
 *  - **Languages install lazily.** `registerLanguage` records the definition; monaco receives it
 *    the first time a matching document is opened. Registering at `setup` time therefore costs
 *    nothing at startup.
 */
export type PluginTextEditorService = {
    registerLanguage(def: PluginTextEditorLanguageDef): PluginCleanup;
    registerPreview(def: PluginTextEditorPreviewDef): PluginCleanup;
    registerAction(def: PluginTextEditorActionDef): PluginCleanup;
};

/**
 * Contribute checks an author can run against their own game from Run > Test.
 *
 * "Test" here has nothing to do with the repo's or your plugin's unit tests: it is a check the
 * *author* starts, that observes *their project*, and that reports a verdict and findings into
 * Studio's Test Report tab. `docs/plugin-test-protocol.md` is the normative contract; four things
 * bite before you have read it:
 *
 *  - **Declare every id in `contributes.tests`.** Registering an id the manifest does not list
 *    throws at load, exactly as an undeclared blueprint node or widget does. Ids must be prefixed
 *    with your plugin id, because the registry is one flat id space shared with Studio's own tests.
 *  - **Declaring a test asks the author for nothing at install time.** It derives no permission,
 *    deliberately - nothing runs until they pick it and press Start.
 *  - **Your `run` may return `passed`, `failed` or `skipped` and nothing else.** `cancelled` and
 *    `errored` are the host's verdicts about you. Cancellation reaches you as `ctx.signal`.
 *  - **What you did not declare in `requires` is absent, not throwing.** `ctx.game` is `undefined`
 *    unless you asked for `game.launch`, so a test must read the handle rather than assume it.
 *  - **Ask the author for input with `parameters`.** The picker draws a control per declaration and
 *    hands the answers back as `ctx.parameters`, which carries your declared ids and nothing else.
 *    A `select` lists its options through a function the host calls when the picker opens, so the
 *    list can be drawn from the project; an empty list greys the test out naming the parameter.
 */
export type PluginTestService = {
    /**
     * The host's {@link TEST_PROTOCOL_VERSION}. Read it at `setup` if your definition needs a
     * contract newer than some Studio you support: refuse there, where you can still decline to
     * register, rather than half-way through a run.
     */
    readonly protocolVersion: number;
    register(definition: TestDefinition): PluginCleanup;
    registerMany(definitions: TestDefinition[]): PluginCleanup;
};

/**
 * Anything a plugin writes through {@link PluginStorageService} is **project content**: it lands in
 * `editor/services/`, inside the versioned working tree, alongside the story and the assets. Two
 * consequences follow, and this service is how a plugin answers both of them.
 */
export type PluginStorageService = {
    readJson<T extends Record<string, any>>(namespace: string): Promise<T | null>;
    /**
     * Writes are **silently discarded while the project is frozen** ({@link PluginWorkspaceService}).
     * That is deliberate at the boundary - it is what keeps a version the author is only *looking* at
     * from being written over - but it means a plugin that mutates its own memory first and writes
     * second ends up with memory the disk does not have. Check `workspace.frozen` before you mutate,
     * not after.
     */
    writeJson<T extends Record<string, any>>(namespace: string, data: T): Promise<void>;
};

/**
 * Why project data is currently read-only: an older version is on screen, the author froze it, or a
 * live session is running on this project.
 *
 * `recovery` is listed for completeness and is one no plugin observes in practice - a recovery shell
 * loads no plugins at all - but it is a state the workspace can be in, and leaving it out of the
 * union would make an exhaustive switch here wrong rather than complete.
 *
 * `live-session` is the one that is only partly a freeze: the story document the session is about
 * stays writable, and everything else in the project - a plugin's own stored documents included -
 * does not. Nothing a plugin can write is on the writable side of it, so for a plugin it behaves
 * exactly like the others: `frozen` is true, and the buttons come off.
 *
 * `taken-over` means another NarraLeaf Studio has opened this project and this window has stopped
 * writing it for good - there is no way back within the window. The workspace replaces its editor
 * with a screen that says so, so a plugin sees it at most once, on its way out.
 */
export type PluginFreezeReason = "revision" | "manual" | "merge" | "recovery" | "live-session" | "taken-over";

/**
 * The state of the project a plugin's data lives in.
 *
 * Studio's version control moves the whole working tree under the editors' feet - restoring a past
 * version, or displaying one read-only while the author browses history - and a plugin store is part
 * of that tree. So there are exactly two things a plugin has to do to be version-controlled, and both
 * are here:
 *
 *  - **Do not offer a write that cannot happen.** While `frozen`, project writes are refused at the
 *    boundary; a plugin that keeps its buttons live lets the author edit and then throws the edit
 *    away. Grey them out (`ui.useFreezeGuard()` renders exactly what Studio's own panels render) and
 *    make every mutation bail before it touches memory.
 *  - **Re-read when Studio does.** {@link registerReloader} enrols your store in the pass Studio runs
 *    after a restore, a thaw, or entering a version view. Skipping it is not a cosmetic staleness
 *    bug: your pre-restore memory is still in RAM, and the author's next edit writes it back over the
 *    version they just restored.
 */
export type PluginWorkspaceService = {
    /** Whether project data may be written right now. Read at call time; never cached. */
    readonly frozen: boolean;
    /** Why, or `null` when the project is writable. */
    readonly freezeReason: PluginFreezeReason | null;
    /** Fires on every change, with the new state. */
    onFreezeChange(listener: (frozen: boolean, reason: PluginFreezeReason | null) => void): PluginCleanup;
    /**
     * Re-read everything this plugin holds in memory, because the project's documents have been
     * replaced.
     *
     * Called with project writes held off and the new version already installed at the read
     * boundary, so a plain `storage.readJson` inside it returns the right bytes. Read before you drop
     * what you have: throwing must leave the plugin with its old data rather than with half of a
     * document. Register once per store, at `setup`.
     */
    registerReloader(reload: () => Promise<void> | void): PluginCleanup;
};

export type PluginAssetsService = {
    getMap(): AssetsMap;
    list<T extends AssetType>(type: T): Asset<T, AssetSource>[];
    get<T extends AssetType>(type: T, assetId: string): Asset<T, AssetSource> | undefined;
    fetch<T extends AssetType>(asset: Asset<T, AssetSource>): Promise<AssetData<T>>;
    createObjectUrl(asset: Asset): Promise<string>;
    revokeObjectUrl(url: string): void;
};

/** An active editor locale code (built-in like "en"/"zh", or a plugin-provided locale). */
export type LocaleCode = string;

/**
 * A plugin's own message tables: `locale code -> (message key -> string)`. This
 * is the plugin's private catalog, unrelated to Studio's own translations.
 * `fallbackLocale` resolves keys the active locale's table lacks (defaults to the
 * first table declared).
 */
export type PluginMessageBundle = {
    messages: Record<string, Record<string, string>>;
    fallbackLocale?: string;
};

/**
 * A translator over a {@link PluginMessageBundle} that follows the editor's
 * active locale. `t()` resolves against the active locale's table, then the
 * fallback table, then returns the key. `{placeholder}` tokens are filled from
 * `params`. Live: `.locale` and `t()` read the current editor locale at call
 * time, so one translator instance is enough - subscribe via
 * {@link PluginI18n.onLocaleChange} to re-render on a language switch.
 */
export type PluginTranslator = {
    readonly locale: LocaleCode;
    t(key: string, params?: Record<string, string | number>): string;
};

/**
 * Read access to the editor's language, so a plugin can localize its OWN strings
 * against the current editor locale and react to live language switches. This is
 * the editor UI language; it is unrelated to a game's player-facing localization.
 */
export type PluginI18n = {
    /** The editor's active locale code. */
    readonly locale: LocaleCode;
    /**
     * Subscribe to editor-language changes. The listener fires with the new
     * locale code whenever the active editor language changes. Returns a
     * {@link PluginCleanup} (also tracked by the host, so it is reclaimed on
     * unload even if you forget to call it).
     */
    onLocaleChange(listener: (locale: LocaleCode) => void): PluginCleanup;
    /** Locale-aware number formatting bound to the editor's active locale. */
    formatNumber(value: number, options?: Intl.NumberFormatOptions): string;
    /** Locale-aware date formatting bound to the editor's active locale. */
    formatDate(value: Date | number, options?: Intl.DateTimeFormatOptions): string;
    /** Locale-aware list formatting bound to the editor's active locale. */
    formatList(items: string[], options?: Intl.ListFormatOptions): string;
    /** Build a translator over the plugin's own message bundle (see {@link PluginTranslator}). */
    createTranslator(bundle: PluginMessageBundle): PluginTranslator;
};

/**
 * The curated plugin API surface. This is intentionally a whitelist:
 * plugins do NOT get access to the workspace service registry. Anything
 * beyond this surface (arbitrary file system access, bash, permission
 * grants) must go through the privileged facade, which is enforced
 * per-plugin by the main process.
 */
/**
 * The curated studio plugin API surface.
 *
 * Convention: every `register*` on a registration sub-service returns a
 * {@link PluginCleanup} that removes exactly that contribution; `registerMany`
 * returns one cleanup removing all of them. The host also tracks each
 * registration, so unload reclaims everything even if you never call the
 * returned cleanup. Registration ids/types must be prefixed with your plugin id.
 * Imperative operations (`editors.*`, `notifications.*`, `i18n.format*`,
 * `blueprintNodes.notify*`) return their natural value, not a cleanup.
 *
 * The one exception: `blueprintNodes.register`/`registerMany` return `void`.
 * Node definitions are session-persistent - removing a live def would orphan
 * nodes in open documents, and the catalog has no removal path - so there is
 * nothing to dispose.
 */
/** One app surface (a page) of the project, as a plugin panel offers it to the author. */
export type PluginSurfaceEntry = {
    id: string;
    name: string;
};

/**
 * One function declared in the project's global blueprint.
 *
 * `fnRef` is what a caller names it by - the same reference the Call Fn node stores - and `params`
 * are its head's parameter pins, so a panel can ask the author for the arguments a call needs
 * instead of hard-coding a shape.
 */
export type PluginBlueprintFnEntry = {
    fnRef: string;
    name: string;
    params: { pinId: string; name: string; valueType: string }[];
};

/** One of the project's named localization keys, with the text it reads in the source language. */
export type PluginLocalizationKeyEntry = {
    name: string;
    sourceText: string;
};

/**
 * The project's interface documents, read-only.
 *
 * The same reason `story.listStories` exists: a plugin panel that has to let the author point at
 * something in their own project needs the catalogue of what there is to point at. Read-only on
 * purpose - authoring surfaces and blueprints stays with Studio, and a plugin that could write
 * either would be a second editor for a document Studio holds open.
 */
export type PluginInterfaceService = {
    /** App surfaces (pages). Stage surfaces are excluded: they are slots, not places to go. */
    listSurfaces(): PluginSurfaceEntry[];
    /**
     * Functions the global blueprint declares.
     *
     * Global ones only, because they are the ones callable from anywhere - a function declared on
     * one surface is not something a plugin can honestly offer as an action, since it exists only
     * while that surface is the one on screen.
     */
    listGlobalFns(): PluginBlueprintFnEntry[];
};

/**
 * One of the words a plugin puts in front of a player, offered for translation.
 *
 * `id` is the plugin's own (letters, digits, and `.` `_` `-` between them) and has to stay the same
 * while the words are the same thing - a translation is kept against it, so an id made from the words
 * themselves would lose every translation the moment the author corrected a letter. The translation
 * unit is `plugin:<pluginId>/<id>`, scoped to the plugin by the host.
 */
export type PluginWordsEntry = {
    id: string;
    /** The words, in the project's source language. */
    text: string;
    /** Where a player meets them, for a translator: "File › Save". The plugin's name when absent. */
    context?: string;
};

/** A plugin's words as they are now, and a way for the host to hear that they changed. */
export type PluginWordsSource = {
    list(): readonly PluginWordsEntry[];
    subscribe?(listener: () => void): () => void;
};

/**
 * The project's own localization keys, read-only, and a place to offer the plugin's own words.
 *
 * A plugin that puts words in front of a player either names a key from this list - one of the
 * project's shared words - or writes them directly and offers them with `registerWords`, so they
 * travel with everything else the project translates. Empty before the keys document has loaded,
 * which is a moment rather than a state - subscribe through `services.workspace.registerReloader` if
 * a panel has to re-read it.
 */
export type PluginLocalizationService = {
    listKeys(): PluginLocalizationKeyEntry[];
    /**
     * Offer the plugin's own words to the project's translation table and exports.
     *
     * Each listed entry with a letter in it gets a row under the plugin's name; the runtime entry
     * reads a word back in the player's language with `app.game.locale.words(id, text)`. List what
     * the author wrote directly; words read from a key are translated as the key and need no entry.
     * Call `subscribe`'s listener whenever the list would answer differently.
     */
    registerWords(source: PluginWordsSource): PluginCleanup;
};

/**
 * Tools this plugin offers the AI agents an author connects to Studio's MCP endpoint (Claude Code,
 * Codex, Cursor and the like).
 *
 * Each tool is declared by name and `write` in the manifest's `contributes.agentTools` - registering
 * an undeclared one throws - and is advertised to agents as `<plugin id>__<tool>`, with every `.`
 * and `-` turned into `_` (`acme.notes.add_note` is `acme_notes__add_note`). A Markdown chapter at
 * `contributes.agentGuide` is served to agents as `agent_guide {chapter: "plugin:<plugin id>"}`.
 *
 * What the host does around every call, so the plugin does not have to:
 *
 *  - **Gates it** exactly as it gates Studio's own tools: a `write: true` tool is refused unless the
 *    author allowed agent writes, and while they paused the agent, the project is frozen or a live
 *    session runs. The author can also switch a plugin's tools off in Settings > Agent access.
 *  - **Checks the arguments** against `inputSchema` before the handler runs, and removes `project`
 *    (the host's routing argument).
 *  - **Holds a reading tool to its plugin storage:** while a `write: false` tool runs,
 *    `storage.writeJson` throws. That is the whole of it - a `write: false` tool is not gated by the
 *    author's write switch, and anything else your `app` can do, its handler can do too. Declare a
 *    tool `write: true` if it changes the project by any route.
 *  - **Makes a writing tool's edit one undo step:** every `storage.writeJson` it does is captured,
 *    and Ctrl+Z puts every namespace back as it was, then calls the reloader you registered with
 *    `workspace.registerReloader` - so register one, or undo will change the file and not your
 *    memory of it.
 *  - **Caps the answer:** text past 60 000 characters is cut, `data` past 60 000 characters of JSON
 *    is left out, and at most one image is passed on.
 *
 * A handler receives the arguments and the client's name, nothing else: whatever it does, it does
 * with this plugin's own `app`.
 */
export type PluginAgentService = {
    registerTool(def: PluginAgentToolDef): PluginCleanup;
    registerTools(defs: PluginAgentToolDef[]): PluginCleanup;
};

import type { PluginInlineTextEffectDef } from "@/lib/plugins/inlineTextEffectRegistry";

export type PluginServices = {
    storage: PluginStorageService;
    assets: PluginAssetsService;
    i18n: PluginI18n;
    /** The state of the project your data lives in; see {@link PluginWorkspaceService}. */
    workspace: PluginWorkspaceService;
    /** Extend Studio's built-in text editor; see {@link PluginTextEditorService}. */
    textEditor: PluginTextEditorService;
    /** Read-only catalogue of surfaces and global functions; see {@link PluginInterfaceService}. */
    interface: PluginInterfaceService;
    /** Read-only catalogue of localization keys; see {@link PluginLocalizationService}. */
    localization: PluginLocalizationService;
    /** Contribute checks to Run > Test; see {@link PluginTestService}. */
    tests: PluginTestService;
    /** Offer tools to AI agents connected to Studio; see {@link PluginAgentService}. */
    agent: PluginAgentService;
    ui: {
        panels: {
            register<TPayload = unknown>(panel: PanelDefinition<TPayload>): PluginCleanup;
            registerMany(panels: PanelDefinition[]): PluginCleanup;
            show(panelId: string): void;
            hide(panelId: string): void;
            toggle(panelId: string): void;
            isVisible(panelId: string): boolean;
        };
        /**
         * `when`, on an action or a menu row, is an expression over context keys
         * ({@link PluginWhen}): Studio evaluates it each time it draws the bar or the menu.
         */
        actions: {
            register(action: PluginActionDefinition): PluginCleanup;
            registerMany(actions: PluginActionDefinition[]): PluginCleanup;
            registerGroup(group: PluginActionGroup): PluginCleanup;
        };
        editors: {
            /**
             * The editor group clips its content host, so a tab component must size itself to the
             * host (`h-full`) and bring its own scroller for anything taller — overflowing content
             * is not scrolled for it.
             */
            open<TPayload = unknown>(tab: EditorTabDefinition<TPayload>, groupId?: string): void;
            close(tabId: string, groupId?: string): void;
        };
        keybindings: {
            register(keybinding: PluginKeybinding): PluginCleanup;
            registerMany(keybindings: PluginKeybinding[]): PluginCleanup;
        };
        /** The values your `when` expressions read; see {@link PluginContextService}. */
        context: PluginContextService;
        notifications: {
            info(message: string): void;
            success(message: string): void;
            warning(message: string): void;
            error(message: string): void;
        };
    };
    /**
     * Contribute a widget type to the interface editor; see {@link PluginWidgetModule}.
     *
     * `get` and `list` answer with a type's name rather than with its module. A widget module is
     * the host's own object - Studio's built-ins carry the editor services in their callbacks - and
     * "which types exist" is the whole of what a plugin can act on.
     */
    widgets: {
        /**
         * Only for the plugins that come with Studio. In a plugin that runs in a frame of its own,
         * which is every other, it throws: a widget is drawn in Studio's own page. What draws one
         * in the game is `app.game.widgets` in the runtime entry.
         */
        register(module: PluginWidgetModule): PluginCleanup;
        /** As {@link register}: only for the plugins that come with Studio. */
        registerMany(modules: PluginWidgetModule[]): PluginCleanup;
        get(type: string): PluginWidgetTypeInfo | undefined;
        list(): PluginWidgetTypeInfo[];
        has(type: string): boolean;
    };
    /**
     * Contribute an inline text effect to the dialogue toolbar; see {@link PluginInlineTextEffectDef}.
     *
     * The author selects text in a line of dialogue and picks the effect, the way they pick bold. The
     * runtime entry draws the result through `app.game.inlineTextEffects` under the same id. The
     * toolbar shows its effects control only while at least one effect is registered.
     */
    inlineTextEffects: {
        register(def: PluginInlineTextEffectDef): PluginCleanup;
        registerMany(defs: PluginInlineTextEffectDef[]): PluginCleanup;
    };
    story: {
        /**
         * Read-only project catalogue, for a plugin panel that has to let the
         * author point at a story location - a recollection entry naming the
         * scene it replays, an achievement naming where it unlocks.
         *
         * Read-only on purpose: creating and editing stories stays with Studio.
         * `listScenes` needs the story document, so it awaits a load; the
         * story list itself is already in memory.
         */
        listStories(): PluginStoryEntry[];
        listScenes(storyId: string): Promise<PluginSceneEntry[]>;
        actions: {
            /**
             * Register a scene-editor palette action (shown under Tools)
             * that creates story blocks. Action ids must be prefixed with the
             * plugin id.
             *
             * A standard story block owes the plugin nothing once inserted. A
             * `{action:"plugin"}` row is the plugin's own: the runtime entry's
             * `app.game.storyActions` runs it, and the fields in `params` are
             * what the scene inspector lets the author change on it.
             */
            register(registration: StoryPluginActionRegistration): PluginCleanup;
            registerMany(registrations: StoryPluginActionRegistration[]): PluginCleanup;
        };
    };
    /**
     * Read-only view of the project's recorded voice, for a plugin that curates
     * spoken content. Absent tables (a project with no voice set up) read as an
     * empty list rather than throwing.
     */
    voice: {
        listUnits(localeCode?: string): Promise<PluginVoiceUnitEntry[]>;
    };
    /** Read-only references to project locations, plus the active-editor and quote streams. */
    references: PluginReferencesService;
    blueprintNodes: {
        /** Session-persistent: returns `void` (node defs cannot be removed once registered). */
        register(def: PluginBlueprintNodeDef): void;
        /** Session-persistent: returns `void` (node defs cannot be removed once registered). */
        registerMany(defs: PluginBlueprintNodeDef[]): void;
        registerDynamicSelectOptionsSource(
            sourceId: string,
            provider: () => BlueprintInspectorParamSelectOption[],
        ): PluginCleanup;
        notifyDynamicSelectOptionsChanged(): void;
    };
};

const PLUGIN_DEFINITION_MARKER = "__nlsPluginDefinition";

export function definePlugin(definition: PluginDefinition): PluginDefinition {
    if (!definition || typeof definition.setup !== "function") {
        throw new Error("Plugin definition requires a setup(app) function");
    }
    return Object.freeze({
        ...definition,
        [PLUGIN_DEFINITION_MARKER]: true,
    });
}

export function isPluginDefinition(value: unknown): value is PluginDefinition {
    return (
        typeof value === "object" &&
        value !== null &&
        (value as Record<string, unknown>)[PLUGIN_DEFINITION_MARKER] === true &&
        typeof (value as PluginDefinition).setup === "function"
    );
}
