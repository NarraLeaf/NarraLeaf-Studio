import { registerPluginUIStructs } from "@shared/types/ui-editor/builtinStructs";
import { getInterface } from "@/lib/app/bridge";
import { createPluginPrivilegedFacade } from "@/lib/app/privilegedFacade";
import { loadFramedPlugin } from "./realm/framedPlugin";
import * as React from "react";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as ReactJsxDevRuntime from "react/jsx-dev-runtime";
import {
    isPluginDefinition,
    definePlugin,
    ui as pluginUi,
    AssetSource,
    AssetType,
    PanelPosition,
    type PluginApp,
    type PluginBlueprintNodeDef,
    type PluginCleanup,
    type PluginMessageBundle,
    type PluginReference,
    type PluginReferenceCandidate,
    type PluginTranslator,
    type PluginVoiceUnitEntry,
    type PluginWidgetTypeInfo,
} from "@/plugin";
import type { BlueprintNodeDef } from "@/lib/ui-editor/blueprint-nodes/types";
import type {
    RuntimePluginGame,
    RuntimePluginLogLevel,
} from "@/lib/ui-editor/runtime/plugins/runtimePluginApi";
import type { RuntimePluginHost } from "@/lib/ui-editor/runtime/plugins/runtimePluginHost";
import { i18nStore, translate } from "@/lib/i18n";
import { workspacePluginSession } from "./workspacePluginSession";
import { isActionMenuAction, isActionMenuSeparator } from "@/apps/workspace/components/ui/actionMenuModel";
import type { ActionDefinition, ActionGroup, ActionMenuItem, PanelDefinition } from "@/apps/workspace/registry/types";
import { guardPluginAction, guardPluginActionGroup, guardPluginPanel } from "./pluginWorkspaceGuard";
import { createPluginWhenScope, readsContextKeys, type PluginActionDefinition } from "./pluginWhen";
import { guardPluginWidgetModule } from "./pluginWidgetGuard";
import { uiTextSitesFromPluginDeclaration } from "@shared/types/ui-editor/textSource";
import { registerPluginWords } from "@/lib/workspace/services/localization/pluginWords";
import type { PluginWidgetModule } from "./pluginWidgetApi";
import type { UIWidgetModule } from "@/lib/ui-editor/widget-modules/types";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import { StoryService } from "@/lib/workspace/services/story/StoryService";
import { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import { LocalizationService } from "@/lib/workspace/services/localization/LocalizationService";
import { collectDeclaredBlueprintFns } from "@/lib/workspace/services/ui-editor/blueprint/fnCatalog";
import { VoiceService } from "@/lib/workspace/services/voice/VoiceService";
import { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import { listSceneIdsInDocumentOrder } from "@shared/types/story/order";
import { pluginDisplayName } from "@shared/utils/pluginDisplayText";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { storeWrite } from "@/lib/workspace/services/autosave/writeReport";
import { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import { ServiceAssetsService } from "@/lib/workspace/services/core/ServiceAssetsService";
import { WorkspaceFreezeService } from "@/lib/workspace/services/core/WorkspaceFreezeService";
import { WorkspaceReloadService } from "@/lib/workspace/services/core/WorkspaceReloadService";
import { BlueprintNodeCatalogService } from "@/lib/workspace/services/ui-editor/BlueprintNodeCatalogService";
import { ProjectDependencyService } from "@/lib/workspace/services/core/ProjectDependencyService";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import { testRegistry } from "@/lib/testing/registry";
import { TEST_PROTOCOL_VERSION } from "@/lib/testing/types";
import type { WorkspacePluginDescriptor } from "@shared/types/plugins";
import { FsRejectErrorCode } from "@shared/types/os";
import { pluginStoreNamespace } from "@shared/utils/pluginStorage";
import type { HistoryService } from "@/lib/workspace/services/history/HistoryService";
import { projectHistoryScope } from "@/lib/workspace/services/history/historyScopes";
import { pluginAgentToolRegistry } from "@/lib/workspace/services/agent/pluginToolRegistry";
import { createPluginAgentFacade } from "./pluginAgentTools";
import { inlineTextEffectRegistry, normalizeInlineTextEffectDef } from "./inlineTextEffectRegistry";
import { editorSubjectOf } from "@/apps/workspace/modules/lint/problemsScope";
import { isTextEditableAsset } from "@/apps/workspace/modules/assets/editors/text/textEditableFiles";
import { blueprintListCommand } from "@/lib/agent-core";
import { blueprintDisplayName } from "@shared/types/ui-editor/ownerLabels";
import { categoryOfAssetType } from "@/lib/workspace/services/assets/assetTypes";
import type { Asset } from "@/lib/workspace/services/assets/types";
import type { EditorTab } from "@/lib/workspace/services/ui/types";
import { subscribeWorkspaceReferenceQuote } from "./workspaceReferenceBridge";

type PluginModule = {
    default?: unknown;
    plugin?: unknown;
};

const PLUGIN_INTERPOLATION = /\{(\w+)\}/g;

function pluginInterpolate(template: string, params?: Record<string, string | number>): string {
    if (!params) {
        return template;
    }
    return template.replace(PLUGIN_INTERPOLATION, (match, name: string) =>
        name in params ? String(params[name]) : match,
    );
}

/**
 * Build a translator over a plugin's own message bundle that follows the editor
 * locale live: `.locale` and `t()` read `i18nStore` at call time, so one
 * instance stays correct across language switches.
 */
function createPluginTranslator(bundle: PluginMessageBundle): PluginTranslator {
    const fallbackLocale = bundle.fallbackLocale ?? Object.keys(bundle.messages)[0] ?? "";
    const resolve = (key: string): string => {
        const active = i18nStore.getLocale();
        const primary = bundle.messages[active]?.[key];
        if (primary !== undefined) {
            return primary;
        }
        return bundle.messages[fallbackLocale]?.[key] ?? key;
    };
    return {
        get locale() {
            return i18nStore.getLocale();
        },
        t: (key, params) => pluginInterpolate(resolve(key), params),
    };
}

/** Enforce that a plugin-registered id/type is namespaced under the plugin id. */
function assertOwnedId(pluginId: string, id: string, kind: string): void {
    const trimmed = typeof id === "string" ? id.trim() : "";
    if (!trimmed.startsWith(`${pluginId}.`)) {
        throw new Error(`[plugin:${pluginId}] ${kind} id "${id}" must be prefixed with "${pluginId}."`);
    }
}

export type WorkspacePluginLoadResult =
    | {
        pluginId: string;
        ok: true;
        cleanup?: PluginCleanup;
        /**
         * Set when the plugin's `setup` was still running as this was answered: it is waiting for
         * the author, or for something slow. Resolves to how it ended, or to null when the plugin
         * was stopped before it did.
         */
        late?: Promise<WorkspacePluginLoadResult | null>;
    }
    | {
        pluginId: string;
        /** The plugin's name in the editor's language when it failed, for the notice that says so. */
        pluginName?: string;
        ok: false;
        error: string;
    };

export async function loadWorkspacePlugins(ctx: WorkspaceContext): Promise<WorkspacePluginLoadResult[]> {
    exposePluginModule();
    return workspacePluginSession(ctx).enqueue(() => loadWorkspacePluginsNow(ctx));
}

/**
 * Start one plugin in a workspace that is already open.
 *
 * The plugins panel calls this after the main process has enabled or authorized a plugin, so the
 * author gets the thing they just switched on instead of a note asking them to reopen the project.
 * Returns null when there is nothing to start here: a plugin that ships only a `runtime` entry
 * extends the game, not the editor, and never appears in the workspace descriptor list.
 */
export async function activateWorkspacePlugin(
    ctx: WorkspaceContext,
    pluginId: string,
): Promise<WorkspacePluginLoadResult | null> {
    exposePluginModule();
    return workspacePluginSession(ctx).enqueue(async () => {
        const session = workspacePluginSession(ctx);
        if (session.isRunning(pluginId)) {
            return { pluginId, ok: true } as WorkspacePluginLoadResult;
        }
        if (suppressedPluginIds(ctx).has(pluginId)) {
            return null;
        }
        const descriptor = (await fetchWorkspacePluginDescriptors())
            .find(candidate => candidate.plugin.id === pluginId);
        if (!descriptor) {
            return null;
        }
        return loadWorkspacePlugin(ctx, descriptor);
    });
}

/**
 * Stop one plugin in a workspace that is already open, reclaiming everything it registered.
 *
 * Answers false when it was not running here, which is not a failure - a disabled plugin, a
 * runtime-only one, and one this project suppresses all reach this the same way.
 */
export async function deactivateWorkspacePlugin(ctx: WorkspaceContext, pluginId: string): Promise<boolean> {
    return workspacePluginSession(ctx).enqueue(async () => {
        const session = workspacePluginSession(ctx);
        if (!session.isRunning(pluginId)) {
            session.forget(pluginId);
            return false;
        }
        await session.unload(pluginId);
        return true;
    });
}

/** Unload everything this workspace loaded. The workspace's own teardown; also what recovery needs. */
export async function unloadWorkspacePlugins(ctx: WorkspaceContext): Promise<void> {
    return workspacePluginSession(ctx).enqueue(() => workspacePluginSession(ctx).unloadAll());
}

async function fetchWorkspacePluginDescriptors(): Promise<WorkspacePluginDescriptor[]> {
    const result = await getInterface().plugins.getWorkspacePlugins();
    if (!result.success) {
        throw new Error(result.error ?? "Failed to load workspace plugins");
    }
    return result.data.plugins;
}

/**
 * Plugins this project's dependency resolution flagged as incompatible (e.g. a built-in plugin whose
 * major version changed across a Studio update). Checked before import()/setup(), which is what
 * keeps their nodes, widgets, and actions from registering and corrupting the open project.
 */
function suppressedPluginIds(ctx: WorkspaceContext): Set<string> {
    return new Set(
        ctx.services.get<ProjectDependencyService>(Services.ProjectDependency).getSuppressedPluginIds(),
    );
}

async function loadWorkspacePluginsNow(ctx: WorkspaceContext): Promise<WorkspacePluginLoadResult[]> {
    const descriptors = await fetchWorkspacePluginDescriptors();
    const suppressed = suppressedPluginIds(ctx);
    // Withheld plugins are not announced from here. The workspace already warns about every
    // dependency it cannot meet - absent, withheld, or switched off - from the resolution itself,
    // and leads to the screen that can act on all three. A second toast for one of those three
    // would say the same thing in different words, and offer less.
    const eligible = descriptors.filter(descriptor => !suppressed.has(descriptor.plugin.id));

    const loadResults = await Promise.all(
        eligible.map(descriptor => loadWorkspacePlugin(ctx, descriptor)),
    );

    return loadResults;
}

let pluginEntryLoadSerial = 0;

/**
 * The specifier to `import()` for one load of a plugin entry.
 *
 * `entryUrl` names the plugin, its version and the entry path, and nothing else - and installing
 * from a directory is a file copy, so an author who rebuilds and reinstalls without bumping the
 * version gets byte-for-byte the same URL back. The module registry is keyed by URL, so a second
 * `import()` hands over the module already loaded and a reload would only re-run the *old* code's
 * `setup()`. The `no-store` on the plugin protocol handler does not reach this - it governs the
 * HTTP cache, which is not what is holding the module.
 *
 * A per-load token in the query defeats the registry, and the handler never sees it: plugin entries
 * resolve from the pathname alone. Nothing stale hides behind the entry either, because the handler
 * serves only the entries the manifest declares - a relative sub-import inside a plugin 404s, so a
 * self-contained bundle is the only shape that loads at all.
 *
 * The superseded module stays in the registry, ESM having no eviction. That is the standing cost of
 * a reload, bounded by how many times the author presses it.
 */
export function pluginEntryImportSpecifier(entryUrl: string): string {
    pluginEntryLoadSerial += 1;
    return `${entryUrl}${entryUrl.includes("?") ? "&" : "?"}nlsLoad=${pluginEntryLoadSerial}`;
}

/** What undoes a plugin that was run, and - while its `setup` has not finished - how that will end. */
type RunningPluginEntry = { undo: () => Promise<void>; starting?: Promise<void> };

/**
 * Run a plugin's entry and answer with what undoes it.
 *
 * In this page for a plugin Studio ships; in a frame of its own for any other, when main handed
 * one over (`descriptor.frameUrl`). Either way the `app` built here is the plugin's real one and
 * stays in this page - a framed plugin holds a look-alike that can only ask this one for things.
 */
async function runPluginEntry(
    ctx: WorkspaceContext,
    descriptor: WorkspacePluginDescriptor,
    app: PluginApp,
): Promise<RunningPluginEntry> {
    if (descriptor.frameUrl) {
        const ui = ctx.services.get<UIService>(Services.UI);
        const assetEvents = ctx.services.get<AssetsService>(Services.Assets).getEvents();
        const uiStore = ui.getStore();
        const framed = await loadFramedPlugin({
            app,
            frameUrl: descriptor.frameUrl,
            entryUrl: pluginEntryImportSpecifier(descriptor.entryUrl),
            testProtocolVersion: TEST_PROTOCOL_VERSION,
            log: (level, message) => {
                (level === "error" ? console.error : level === "warning" ? console.warn : console.info)(message);
            },
            panels: {
                getVisibility: () => ui.panels.getVisibility(),
                onChange: listener => {
                    const offVisibility = ui.getEvents().on("panelVisibilityChanged", () => listener());
                    const offState = ui.getEvents().on("stateChanged", change => {
                        if (change.panelVisibility) {
                            listener();
                        }
                    });
                    return () => {
                        offVisibility();
                        offState();
                    };
                },
            },
            tabs: {
                isOpen: tabId => uiStore.getEditorTabs().some(tab => tab.id === tabId),
                close: tabId => uiStore.closeEditorTab(tabId),
            },
            // The catalogue is too large to compare on every exchange, so its changes are
            // announced. `groupsUpdated` among them: it is all that is said when the whole library
            // is read again from disk - a version restored, a past one opened.
            followAssets: changed => {
                const stops = [
                    assetEvents.on("updated", changed),
                    assetEvents.on("deleted", changed),
                    assetEvents.on("imported", changed),
                    assetEvents.on("groupsUpdated", changed),
                ];
                return () => {
                    for (const stop of stops) {
                        stop();
                    }
                };
            },
        });
        return { undo: () => framed.dispose(), starting: framed.starting };
    }

    const mod = await import(pluginEntryImportSpecifier(descriptor.entryUrl)) as PluginModule;
    const definition = resolvePluginDefinition(mod);
    const setupResult = await definition.setup(app);
    return {
        undo: async () => {
            if (typeof setupResult === "function") {
                try {
                    await setupResult();
                } catch (error) {
                    console.error(`[plugin:${descriptor.plugin.id}] cleanup failed:`, error);
                }
            }
        },
    };
}

async function loadWorkspacePlugin(
    ctx: WorkspaceContext,
    descriptor: WorkspacePluginDescriptor,
): Promise<WorkspacePluginLoadResult> {
    const runtime = createPluginPrivilegedFacade(descriptor.plugin);
    const { app, dispose } = createPluginApp(ctx, descriptor, runtime.app);
    try {
        const { undo, starting } = await runPluginEntry(ctx, descriptor, app);
        const cleanup = async () => {
            await undo();
            dispose();
            runtime.revoke();
        };

        await getInterface().plugins.reportLoadError(descriptor.plugin.id, null);
        workspacePluginSession(ctx).markLoaded(descriptor.plugin.id, cleanup, starting !== undefined);
        return {
            pluginId: descriptor.plugin.id,
            ok: true,
            cleanup,
            ...(starting ? { late: followLateSetup(ctx, descriptor, starting, cleanup) } : {}),
        };
    } catch (error) {
        // Reclaim any registrations made before setup failed.
        dispose();
        runtime.revoke();
        return recordLoadFailure(ctx, descriptor, error);
    }
}

async function recordLoadFailure(
    ctx: WorkspaceContext,
    descriptor: WorkspacePluginDescriptor,
    error: unknown,
): Promise<WorkspacePluginLoadResult> {
    const message = error instanceof Error ? error.message : String(error);
    await getInterface().plugins.reportLoadError(descriptor.plugin.id, message);
    workspacePluginSession(ctx).markFailed(descriptor.plugin.id, message);
    return {
        pluginId: descriptor.plugin.id,
        pluginName: pluginDisplayName(descriptor.manifest, i18nStore.getLocale()) || descriptor.plugin.id,
        ok: false,
        error: message,
    };
}

/**
 * See a plugin's `setup` through after the load has gone on without it.
 *
 * It counts as running meanwhile - what it has registered so far works, and it can be switched
 * off like any other - so what is left is to say when the rest of it is there, or to take it all
 * back when `setup` fails after all. In the session's queue, so that neither happens in the middle
 * of the plugin being stopped; and only for the run it belongs to, since the plugin may have been
 * stopped and started again by then.
 */
async function followLateSetup(
    ctx: WorkspaceContext,
    descriptor: WorkspacePluginDescriptor,
    starting: Promise<void>,
    cleanup: () => Promise<void>,
): Promise<WorkspacePluginLoadResult | null> {
    const pluginId = descriptor.plugin.id;
    const session = workspacePluginSession(ctx);
    const outcome = await starting.then(() => null, error => ({ error: error as unknown }));
    return session.enqueue(async () => {
        if (!session.isRunningAs(pluginId, cleanup)) {
            return null;
        }
        if (outcome === null) {
            // Again, for whoever reads what plugins contribute when one starts.
            session.markLoaded(pluginId, cleanup);
            return { pluginId, ok: true, cleanup };
        }
        await session.unload(pluginId);
        return recordLoadFailure(ctx, descriptor, outcome.error);
    });
}

export function resolvePluginDefinition(mod: PluginModule) {
    const definition = mod.default ?? mod.plugin;
    if (!isPluginDefinition(definition)) {
        throw new Error("Plugin entry must default-export definePlugin({ setup })");
    }
    return definition;
}

type PluginModuleGlobal = {
    definePlugin: typeof definePlugin;
    ui: typeof pluginUi;
    AssetType: typeof AssetType;
    AssetSource: typeof AssetSource;
    PanelPosition: typeof PanelPosition;
    externals: {
        react: typeof React;
        reactDom: typeof ReactDOM;
        reactDomClient: typeof ReactDOMClient;
        jsxRuntime: typeof ReactJsxRuntime;
        jsxDevRuntime: typeof ReactJsxDevRuntime;
    };
};

export function exposePluginModule(): void {
    const global = globalThis as typeof globalThis & {
        __NLS_PLUGIN_MODULE__?: PluginModuleGlobal;
    };
    if (global.__NLS_PLUGIN_MODULE__) {
        return;
    }
    // Frozen and defined non-writable/non-configurable so no plugin can
    // replace or poison the module that later-loading plugins import.
    // ESM namespace objects (React etc.) are spec-immutable already; freezing
    // the wrapper objects is sufficient. pluginUi is frozen at its source.
    const moduleValue: PluginModuleGlobal = Object.freeze({
        definePlugin,
        ui: pluginUi,
        AssetType: Object.freeze(AssetType),
        AssetSource: Object.freeze(AssetSource),
        PanelPosition: Object.freeze(PanelPosition),
        externals: Object.freeze({
            react: React,
            reactDom: ReactDOM,
            reactDomClient: ReactDOMClient,
            jsxRuntime: ReactJsxRuntime,
            jsxDevRuntime: ReactJsxDevRuntime,
        }),
    });
    Object.defineProperty(global, "__NLS_PLUGIN_MODULE__", {
        value: moduleValue,
        writable: false,
        configurable: false,
        enumerable: false,
    });
}

/**
 * Blueprint node registrations must match the manifest's declarative
 * contributes list: the static project validation (pack compile) trusts
 * contributes to know which plugin provides a node's runtime execute, so an
 * undeclared registration would silently break packaged games.
 */
function assertDeclaredBlueprintNode(descriptor: WorkspacePluginDescriptor, type: string): void {
    if (!descriptor.manifest.contributes.blueprintNodes.includes(type)) {
        throw new Error(
            `Blueprint node type is not declared in manifest contributes.blueprintNodes: ${type}. ` +
            "Declare it so Studio can statically validate projects that use it.",
        );
    }
}

/**
 * What `app.services.widgets.get` / `.list` answer with.
 *
 * A registered module is a host object whose callbacks are handed the editor services, so it is not
 * something to pass out by reference - the plugin's own modules are wrapped before they are stored
 * (see `pluginWidgetGuard`) and Studio's built-ins never were. A name and a type id is what a plugin
 * can act on: whether to contribute a variant of a type, or what to call one in its own interface.
 */
function describeWidgetType(module: UIWidgetModule | undefined): PluginWidgetTypeInfo | undefined {
    if (!module) {
        return undefined;
    }
    return {
        type: module.type,
        displayName: module.displayName,
        extends: module.extends,
        ownerPluginId: widgetModuleRegistry.getOwner(module.type),
    };
}

function assertDeclaredInlineTextEffect(descriptor: WorkspacePluginDescriptor, id: string): void {
    if (!descriptor.manifest.contributes.inlineTextEffects.includes(id)) {
        throw new Error(
            `Inline text effect is not declared in manifest contributes.inlineTextEffects: ${id}. ` +
            "Declare it so Studio can ship the plugin with projects that use it.",
        );
    }
}

function assertDeclaredWidget(descriptor: WorkspacePluginDescriptor, type: string): void {
    if (!descriptor.manifest.contributes.widgets.includes(type)) {
        throw new Error(
            `Widget type is not declared in manifest contributes.widgets: ${type}. ` +
            "Declare it so Studio can statically validate projects that use it.",
        );
    }
}

/**
 * Test registrations must match `contributes.tests` for a reason the other two
 * do not share: the manifest is the only thing that can say what a plugin checks
 * *before its code runs*. The Launcher lists a plugin's tests from the manifest
 * alone, so a test that exists only at registration time is one the author is
 * never told about until they have already installed and loaded the plugin.
 */
function assertDeclaredTest(descriptor: WorkspacePluginDescriptor, id: string): void {
    if (!descriptor.manifest.contributes.tests.includes(id)) {
        throw new Error(
            `Test id is not declared in manifest contributes.tests: ${id}. ` +
            "Declare it so Studio can list what this plugin checks before loading it.",
        );
    }
}

/**
 * Build the `game` handed to a plugin node's execute while it runs in the editor.
 *
 * Studio is an environment that backs nothing. Game shells each pass the
 * {@link RuntimePluginHost} subset they can actually serve — the Dev Mode window,
 * the preview shell, the web export all differ — and the editor's subset is empty:
 * there is no playthrough to read state from, no save file, no game to draw an
 * overlay over. So every capability-gated domain is *absent from this object*,
 * indistinguishable from one the manifest never declared, and only the five
 * always-present members remain. Plugin nodes already have to survive that (the
 * web export has no sidecar either); running in the editor is the same situation.
 *
 * Nothing here closes over `hostAdapter`. Routing the host context back in through
 * a side door would undo exactly what narrowing the plugin execute achieved.
 */
function createEditorRuntimePluginGame(descriptor: WorkspacePluginDescriptor): RuntimePluginGame {
    const pluginId = descriptor.plugin.id;
    const log = (level: RuntimePluginLogLevel, message: string): void => {
        const line = `[plugin:${pluginId}] ${message}`;
        if (level === "error") {
            console.error(line);
        } else if (level === "warning") {
            console.warn(line);
        } else {
            console.info(line);
        }
    };
    // Registration belongs to `setup(app)` in a game environment. In Studio the
    // equivalent is `app.services.*`, which the plugin already used to get this
    // node registered - so a call here is a mistake worth naming, not a silent
    // no-op that drops a contribution on the floor.
    const registrationUnavailable = (namespace: string): never => {
        throw new Error(
            `[plugin:${pluginId}] app.game.${namespace} is only available in a game runtime entry; ` +
            `use app.services.${namespace} from the studio entry instead.`,
        );
    };
    const storyActionsUnavailable = (): never => {
        throw new Error(
            `[plugin:${pluginId}] app.game.storyActions is only available in a game runtime entry; ` +
            "it registers what runs when the story reaches the row, which only a running game does.",
        );
    };

    return {
        blueprintNodes: {
            register: () => registrationUnavailable("blueprintNodes"),
            registerMany: () => registrationUnavailable("blueprintNodes"),
        },
        widgets: {
            register: () => registrationUnavailable("widgets"),
            registerMany: () => registrationUnavailable("widgets"),
        },
        inlineTextEffects: {
            register: () => registrationUnavailable("inlineTextEffects"),
            registerMany: () => registrationUnavailable("inlineTextEffects"),
        },
        // Not `registrationUnavailable`: the studio entry's `app.services.story.actions` registers
        // the action the author inserts, which is the other half of the pair rather than this one,
        // and pointing at it would send the reader to the wrong registration.
        storyActions: {
            register: () => storyActionsUnavailable(),
            registerMany: () => storyActionsUnavailable(),
        },
        data: {
            // In a game this reads the copy published with the pack, synchronously.
            // The editor's authored copy lives behind the async storage service, so
            // there is nothing to return in time; documented as "degrade gracefully
            // rather than assume authored data exists", which is what null means.
            readJson: () => {
                log(
                    "warning",
                    "app.game.data is not readable in the editor; read the authored copy through "
                    + "app.services.storage in the studio entry and pass it into the node.",
                );
                return null;
            },
        },
        config: {
            // A build config value is resolved by a build, for the variant it is building. The
            // editor is not building anything, so there is no variant here whose value this could
            // be - and answering with the project's own would be the demo's answer in the release
            // build as often as not.
            get: () => {
                log(
                    "warning",
                    "app.game.config is only readable in a build; in the editor there is no variant "
                    + "for a value to belong to.",
                );
                return null;
            },
        },
        log,
    };
}

/**
 * Adapt a plugin's node definition to the editor catalog's wider execute.
 *
 * The narrowing happens here, mirroring `registerNode` in the runtime loader:
 * the host context carries `hostAdapter`, and with it saves, localization and
 * quit - none of which the manifest declared or the user approved. Only the
 * fields of {@link RuntimeBlueprintNodeContext} cross over, plus the same
 * capability-gated `game` the plugin's runtime entry would see.
 *
 * `scope` and `requiresHostApi` are dropped for a related reason. Neither is on
 * `PluginBlueprintNodeDef`, but a plugin ships compiled JavaScript, so the type
 * only states the contract - it cannot enforce it. Both say where a node may
 * appear, which is the host's answer: `requiresHostApi` claims a host API the
 * narrowed context does not reach anyway, and a stray `scope` is worse than
 * ignored, since `resolveEffectiveBlueprintNodePins` reads the mere presence of
 * one as "widget-scoped variant" and strips the node's element pin.
 *
 * `description` goes too: it is a key into Studio's own catalog, and a plugin has no keys there -
 * a string of its own would be looked up as one and drawn back raw.
 */
function toEditorBlueprintNodeDef(
    def: PluginBlueprintNodeDef,
    game: RuntimePluginGame,
): BlueprintNodeDef {
    const { scope: _scope, requiresHostApi: _requiresHostApi, description: _description, ...declared } =
        def as PluginBlueprintNodeDef & Partial<Pick<BlueprintNodeDef, "scope" | "requiresHostApi" | "description">>;
    return {
        ...declared,
        execute: hostCtx => def.execute({
            params: hostCtx.params,
            resolveInput: hostCtx.resolveInput,
            eventName: hostCtx.eventName,
            eventPayload: hostCtx.eventPayload,
            signal: hostCtx.signal,
            game,
        }),
    };
}

/**
 * Keep a plugin's group in a menu of its own.
 *
 * A group declares where it lands on the macOS menu bar, and two of those slots are load-bearing
 * for Studio itself: `edit` lets a group's items stand in for the system Copy/Cut/Paste (and so
 * inherit their Cmd shortcuts), and `window` sits among the standard window commands. Those
 * belong to the surfaces Studio ships. A plugin still gets a full top-level menu - it just
 * cannot quietly become the thing Cmd+V does.
 *
 * `menuRole` is dropped for the same reason: it only means anything in the `edit` slot.
 */
function confineToOwnMenu(group: ActionGroup): ActionGroup {
    return {
        ...group,
        menuSlot: group.menuSlot === "none" ? "none" : "top-level",
        actions: group.actions?.map(action =>
            isActionMenuSeparator(action) ? action : { ...action, menuRole: undefined },
        ),
        items: group.items?.map(stripMenuRole),
    };
}

function stripMenuRole(item: ActionMenuItem): ActionMenuItem {
    if (isActionMenuSeparator(item)) {
        return item;
    }
    if (isActionMenuAction(item)) {
        return { ...item, menuRole: undefined };
    }
    return { ...item, items: item.items.map(stripMenuRole) };
}

export function createPluginApp(
    ctx: WorkspaceContext,
    descriptor: WorkspacePluginDescriptor,
    privileged: PluginApp["privileged"],
): { app: PluginApp; dispose: () => void } {
    const ui = ctx.services.get<UIService>(Services.UI);
    const assets = ctx.services.get<AssetsService>(Services.Assets);
    const storage = ctx.services.get<ServiceAssetsService>(Services.ServiceAssets);
    const blueprintNodes = ctx.services.get<BlueprintNodeCatalogService>(Services.BlueprintNodeCatalog);
    const story = ctx.services.get<StoryService>(Services.Story);
    const uiDocument = ctx.services.get<UIDocumentService>(Services.UIDocument);
    const localBlueprint = ctx.services.get<LocalBlueprintService>(Services.LocalBlueprint);
    const localization = ctx.services.get<LocalizationService>(Services.Localization);
    const freeze = ctx.services.get<WorkspaceFreezeService>(Services.WorkspaceFreeze);
    const workspaceReload = ctx.services.get<WorkspaceReloadService>(Services.WorkspaceReload);
    const uiEditorState = ctx.services.get<UIEditorStateService>(Services.UIEditorState);

    const referenceSignature = (reference: PluginReference | null): string =>
        reference ? JSON.stringify(reference) : "null";

    /** The focused editor tab, tolerating a partial UI service in tests and early startup. */
    const currentEditorTab = (): EditorTab | null =>
        typeof ui.editor?.getActive === "function" ? ui.editor.getActive() : null;

    const activeReferenceOf = (tab: EditorTab | null): PluginReference | null => {
        if (!tab) {
            return null;
        }
        const subject = editorSubjectOf(tab);
        if (!subject) {
            return null;
        }
        const payload = tab.payload && typeof tab.payload === "object"
            ? tab.payload as Record<string, unknown>
            : null;
        const payloadAsset = payload && typeof payload.asset === "object" && payload.asset !== null
            ? payload.asset as Asset<AssetType, AssetSource>
            : undefined;
        const title = tab.title.trim();
        switch (subject.kind) {
            case "storyScene": {
                const stories = typeof story?.listStories === "function" ? story.listStories() : [];
                const storyName = stories.find(entry => entry.id === subject.storyId)?.name;
                const sceneName = title || subject.sceneId;
                return {
                    kind: "scene",
                    name: sceneName,
                    ...(storyName ? { subtitle: storyName, storyName } : {}),
                    storyId: subject.storyId,
                    sceneId: subject.sceneId,
                    sceneName,
                    path: `story:${subject.storyId}/scene:${subject.sceneId}`,
                };
            }
            case "story": {
                const stories = typeof story?.listStories === "function" ? story.listStories() : [];
                const storyName = title || stories.find(entry => entry.id === subject.storyId)?.name || subject.storyId;
                return {
                    kind: "story",
                    name: storyName,
                    storyId: subject.storyId,
                    storyName,
                    path: `story:${subject.storyId}`,
                };
            }
            case "surface": {
                let name = "";
                try {
                    name = uiDocument.getDocument().surfaces.find(surface => surface.id === subject.surfaceId)?.name ?? "";
                } catch {
                    // The document may not be loaded yet during recovery; the tab title still locates it.
                }
                name ||= title;
                return {
                    kind: "surface",
                    name: name || subject.surfaceId,
                    surfaceId: subject.surfaceId,
                    path: `ui:surface/${subject.surfaceId}`,
                };
            }
            case "component": {
                let name = "";
                try {
                    name = uiDocument.getDocument().components?.find(component => component.id === subject.componentId)?.name ?? "";
                } catch {
                    // Same as above: the id is still a usable locator.
                }
                name ||= title;
                return {
                    kind: "component",
                    name: name || subject.componentId,
                    componentId: subject.componentId,
                    path: `ui:component/${subject.componentId}`,
                };
            }
            case "blueprint": {
                let name = "";
                try {
                    const blueprint = localBlueprint.getBlueprintDocument().blueprints[subject.blueprintId];
                    name = blueprint ? blueprintDisplayName(blueprint, translate) : "";
                } catch {
                    // Fall back to the tab title or id if the graph document is not ready.
                }
                name ||= title;
                return {
                    kind: "blueprint",
                    name: name || subject.blueprintId,
                    blueprintId: subject.blueprintId,
                    path: `blueprint:${subject.blueprintId}`,
                };
            }
            case "character": {
                let name = "";
                try {
                    const character = ctx.services.get<CharacterService>(Services.Character)?.getCharacter(subject.characterId);
                    name = character?.profile.getName() ?? "";
                } catch {
                    // The cast may be unavailable in recovery; fall back to the tab title or id.
                }
                name ||= title;
                return {
                    kind: "character",
                    name: name || subject.characterId,
                    characterId: subject.characterId,
                    path: `character:${subject.characterId}`,
                };
            }
            case "asset": {
                const isText = tab.id.startsWith("narraleaf-studio:assets:text-editor-")
                    || (payloadAsset ? isTextEditableAsset(payloadAsset) : false);
                const previewType = /^narraleaf-studio:assets:([a-z]+)-preview-/.exec(tab.id)?.[1];
                const assetType = payloadAsset?.type ?? (isText ? AssetType.Other : previewType);
                return {
                    kind: isText ? "text" : "asset",
                    name: payloadAsset?.name || title || subject.assetId,
                    assetId: subject.assetId,
                    ...(assetType ? { assetType } : {}),
                    path: `asset:${assetType ?? "unknown"}/${subject.assetId}`,
                };
            }
        }
    };

    const assetFolderName = (asset: Asset<AssetType, AssetSource>): string | undefined => {
        if (!asset.groupId) {
            return undefined;
        }
        try {
            const groups = assets.getGroupAssetsManager().getGroups(categoryOfAssetType(asset.type));
            return groups.find(group => group.id === asset.groupId)?.name;
        } catch {
            return undefined;
        }
    };

    const listReferenceCandidates = async (): Promise<PluginReferenceCandidate[]> => {
        const out: PluginReferenceCandidate[] = [];
        const stories = typeof story?.listStories === "function" ? story.listStories() : [];
        for (const entry of stories) {
            out.push({
                key: `story:${entry.id}`,
                kind: "story",
                name: entry.name || entry.id,
                storyId: entry.id,
                storyName: entry.name,
                path: `story:${entry.id}`,
            });
            if (typeof story?.loadStory !== "function") {
                continue;
            }
            let document: Awaited<ReturnType<StoryService["loadStory"]>>;
            try {
                document = await story.loadStory(entry.id);
            } catch {
                continue;
            }
            for (const sceneId of listSceneIdsInDocumentOrder(document)) {
                const scene = document.scenes[sceneId];
                if (!scene) {
                    continue;
                }
                const sceneName = scene.name || scene.runtimeName || scene.id;
                out.push({
                    key: `scene:${entry.id}:${scene.id}`,
                    kind: "scene",
                    name: sceneName,
                    subtitle: entry.name,
                    storyId: entry.id,
                    storyName: entry.name,
                    sceneId: scene.id,
                    sceneName,
                    path: `story:${entry.id}/scene:${scene.id}`,
                });
            }
        }

        try {
            const document = uiDocument.getDocument();
            for (const surface of document.surfaces) {
                out.push({
                    key: `surface:${surface.id}`,
                    kind: "surface",
                    name: surface.name || surface.id,
                    surfaceId: surface.id,
                    path: `ui:surface/${surface.id}`,
                });
            }
            for (const component of document.components ?? []) {
                out.push({
                    key: `component:${component.id}`,
                    kind: "component",
                    name: component.name || component.id,
                    componentId: component.id,
                    path: `ui:component/${component.id}`,
                });
            }
        } catch {
            // A recovery window may not have a readable interface document.
        }

        try {
            const document = localBlueprint.getBlueprintDocument();
            const listed = blueprintListCommand(document, { withGraphs: true, json: true });
            const rows = JSON.parse(listed.out[0] ?? "[]") as Array<{ id: string; name: string }>;
            for (const row of rows) {
                const blueprint = document.blueprints[row.id];
                out.push({
                    key: `blueprint:${row.id}`,
                    kind: "blueprint",
                    name: blueprint ? blueprintDisplayName(blueprint, translate) : row.name || row.id,
                    blueprintId: row.id,
                    path: `blueprint:${row.id}`,
                });
            }
        } catch {
            // Blueprints are optional while the project is still starting up.
        }

        try {
            const characters = ctx.services.get<CharacterService>(Services.Character);
            for (const character of characters?.listCharacter() ?? []) {
                const profile = character.profile.getProfile();
                out.push({
                    key: `character:${profile.id}`,
                    kind: "character",
                    name: profile.name || profile.id,
                    characterId: profile.id,
                    path: `character:${profile.id}`,
                });
            }
        } catch {
            // The cast service may be unavailable in recovery.
        }

        try {
            const map = assets.getAssets();
            for (const records of Object.values(map)) {
                for (const asset of Object.values(records) as Asset<AssetType, AssetSource>[]) {
                    const isText = isTextEditableAsset(asset);
                    const folder = assetFolderName(asset);
                    out.push({
                        key: `asset:${asset.type}:${asset.id}`,
                        kind: isText ? "text" : "asset",
                        name: asset.name || asset.id,
                        ...(folder ? { subtitle: folder } : {}),
                        assetId: asset.id,
                        assetType: asset.type,
                        path: `asset:${asset.type}/${asset.id}`,
                    });
                }
            }
        } catch {
            // An empty asset map is the right answer before the library loads.
        }

        return out;
    };
    // One per plugin, shared by every node it registers - the runtime loader
    // hands a node's execute the same `game` object `setup(app)` received.
    const nodeGame = createEditorRuntimePluginGame(descriptor);
    // Recorded with every widget the plugin contributes: the insert palette says where a widget
    // came from, and the plugin's own name is what the author knows it by everywhere else. Asked
    // for when the palette draws, so it is in whatever language the editor is in by then.
    const shownName = () => pluginDisplayName(descriptor.manifest, i18nStore.getLocale()) || descriptor.plugin.id;
    const widgetOwner = {
        ownerPluginId: descriptor.plugin.id,
        ownerPluginName: shownName,
    };
    const guardWidget = (module: PluginWidgetModule): UIWidgetModule => guardPluginWidgetModule(
        descriptor.plugin.id,
        module,
        nodeGame,
        { documentService: uiDocument, stateService: uiEditorState },
        // Read off the manifest rather than the module: the runtime entry draws the same widget and
        // reads the same declaration, so the two cannot disagree about which props are words.
        uiTextSitesFromPluginDeclaration(module.type, descriptor.manifest.contributes.widgetText?.[module.type]),
    );

    // Every registration a plugin makes through this app object is recorded
    // so the host can reclaim it on unload, even if the plugin's own cleanup
    // forgets to (or setup() throws halfway through).
    const disposables = new Set<() => void>();
    const track = (disposer: () => void): void => {
        disposables.add(disposer);
    };
    const dispose = (): void => {
        for (const disposer of [...disposables].reverse()) {
            try {
                disposer();
            } catch (error) {
                console.error(`[plugin:${descriptor.plugin.id}] failed to dispose registration:`, error);
            }
            disposables.delete(disposer);
        }
    };
    // Track a disposer in the unload bag and hand it back to the plugin. One the plugin calls
    // itself leaves the bag: a plugin that registers again each time its words change does so for
    // as long as the project is open, and nothing should be left of the times before.
    const trackReturn = (disposer: PluginCleanup): PluginCleanup => {
        const once = (): void | Promise<void> => {
            if (disposables.delete(once)) {
                return disposer();
            }
        };
        track(once);
        return once;
    };
    // The row shapes the plugin's nodes hand out. Read off the manifest rather than registered by
    // the plugin, because the running game and the command-line checker need them too and neither
    // runs this entry; held for exactly as long as the plugin is.
    track(registerPluginUIStructs(descriptor.plugin.id, descriptor.manifest.contributes.structs));
    // What this plugin's `when` expressions read, and the actions and menus drawn from them.
    // Studio's bars and menus read `when` as they draw, and draw again when the store says its
    // actions changed - so a key that changes is followed by saying exactly that, once, for the
    // contributions that could look different because of it.
    const offeredByExpression = { actions: new Map<string, ActionDefinition>(), groups: new Map<string, ActionGroup>() };
    let redrawQueued = false;
    const whenScope = createPluginWhenScope({
        frozen: () => freeze.isFrozen(),
        changed: () => {
            if (redrawQueued || (offeredByExpression.actions.size === 0 && offeredByExpression.groups.size === 0)) {
                return;
            }
            redrawQueued = true;
            queueMicrotask(() => {
                redrawQueued = false;
                ui.getStore().updateActions([...offeredByExpression.actions.values()]);
                ui.getStore().updateActionGroups([...offeredByExpression.groups.values()]);
            });
        },
    });
    const registerAction = (action: PluginActionDefinition): PluginCleanup => {
        assertOwnedId(descriptor.plugin.id, action.id, "action");
        // The workspace hands `onClick` the live Workspace; the guard swaps in one whose
        // service registry refuses, so a plugin action cannot reach the default-facade
        // file system. See `pluginWorkspaceGuard`.
        const guarded = guardPluginAction(descriptor.plugin.id, whenScope.action(action));
        ui.getStore().registerAction(guarded);
        if (typeof action.when === "string") {
            offeredByExpression.actions.set(action.id, guarded);
        }
        return trackReturn(() => {
            offeredByExpression.actions.delete(action.id);
            ui.getStore().unregisterAction(action.id);
        });
    };
    // One cleanup that disposes every disposer from a registerMany call (LIFO).
    const combine = (disposers: PluginCleanup[]): PluginCleanup => () => {
        for (const disposer of disposers.splice(0).reverse()) {
            try {
                void disposer();
            } catch (error) {
                console.error(`[plugin:${descriptor.plugin.id}] failed to dispose registration:`, error);
            }
        }
    };

    // Which registration a panel's id stands for now. The store holds one panel per id and takes it
    // out by id, so the cleanup of a registration the plugin has since made again would take out its
    // replacement - which is how a panel in a frame of its own is given a new title in place.
    const panelRegistrations = new Map<string, object>();
    const registerPanel = (panel: PanelDefinition): PluginCleanup => {
        assertOwnedId(descriptor.plugin.id, panel.id, "panel");
        const unregister = ui.panels.register(guardPluginPanel(descriptor.plugin.id, panel) as any);
        const registration = {};
        panelRegistrations.set(panel.id, registration);
        return trackReturn(() => {
            if (panelRegistrations.get(panel.id) === registration) {
                panelRegistrations.delete(panel.id);
                unregister();
            }
        });
    };

    // The reloader the plugin registered, kept here as well as with the reload service: undoing an
    // agent tool's edit puts the plugin's stores back and must then have the plugin re-read them,
    // and only this plugin's reader - not the whole project's reload pass.
    let pluginReloader: { reload: () => Promise<void> | void } | null = null;
    const storeOf = (namespace: string) => pluginStoreNamespace(descriptor.plugin.id, namespace);
    const pluginStoreReport = storeWrite("workspace.shell.save.stores.pluginData", "notRetried");
    const agent = createPluginAgentFacade({
        pluginId: descriptor.plugin.id,
        pluginName: descriptor.manifest.name,
        declared: descriptor.manifest.contributes.agentTools ?? [],
        registry: pluginAgentToolRegistry(ctx),
        track,
        storage: {
            read: async namespace => {
                const result = await storage.readStore(storeOf(namespace));
                if (result.ok) {
                    return result.data;
                }
                if (result.error.code === FsRejectErrorCode.NOT_FOUND) {
                    return null;
                }
                throw new Error(result.error.message);
            },
            write: async (namespace, data) => {
                const result = await storage.writeStore(storeOf(namespace), data as Record<string, unknown>, pluginStoreReport);
                if (!result.ok) {
                    throw new Error(result.error.message);
                }
            },
            remove: async namespace => {
                const result = await storage.deleteStore(storeOf(namespace));
                if (!result.ok) {
                    throw new Error(result.error.message);
                }
            },
        },
        history: () => {
            try {
                const history = ctx.services.get<HistoryService>(Services.History);
                return { pushCommand: request => void history.pushCommand(projectHistoryScope(), request) };
            } catch {
                return null;
            }
        },
        reload: async () => {
            await pluginReloader?.reload();
        },
    });

    const app: PluginApp = {
        plugin: descriptor.plugin,
        manifest: descriptor.manifest,
        privileged,
        services: {
            storage: {
                readJson: async namespace => {
                    const result = await storage.readStore(pluginStoreNamespace(descriptor.plugin.id, namespace));
                    if (result.ok) {
                        return result.data as any;
                    }
                    if (result.error.code === FsRejectErrorCode.NOT_FOUND) {
                        return null;
                    }
                    throw new Error(result.error.message);
                },
                writeJson: async (namespace, data) => {
                    // Refused while one of this plugin's reading agent tools runs; captured for
                    // undo while one of its writing tools does. See `pluginAgentTools`.
                    const settle = await agent.beforeStorageWrite(namespace);
                    // Thrown to the plugin, which may or may not say anything; the save-status
                    // surface tells the author either way, without naming the store's file.
                    const result = await storage.writeStore(storeOf(namespace), data, pluginStoreReport);
                    if (!result.ok) {
                        throw new Error(result.error.message);
                    }
                    settle?.(data);
                },
            },
            assets: {
                getMap: () => assets.getAssets(),
                list: type => Object.values(assets.getAssets()[type] ?? {}) as any,
                get: (type, assetId) => assets.getAssets()[type]?.[assetId] as any,
                fetch: async asset => {
                    const result = await assets.fetch(asset as any);
                    if (!result.success || !result.data) {
                        throw new Error(result.error ?? `Failed to fetch asset: ${asset.id}`);
                    }
                    return result.data as any;
                },
                // Always a `blob:` URL over bytes read from the project, for remote assets too: a
                // plugin handed a project's `https:` URL could put it in the DOM, which is the one
                // thing renderers may not do with a remote address.
                createObjectUrl: async asset => {
                    const result = await assets.fetch(asset as any);
                    if (!result.success || !result.data) {
                        throw new Error(result.error ?? `Failed to fetch asset: ${asset.id}`);
                    }
                    const data = (result.data as { data: unknown }).data;
                    const bytes = data instanceof Uint8Array
                        ? data
                        : new TextEncoder().encode(JSON.stringify(data ?? null));
                    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
                    return URL.createObjectURL(new Blob([buffer]));
                },
                revokeObjectUrl: url => {
                    if (url.startsWith("blob:")) {
                        URL.revokeObjectURL(url);
                    }
                },
            },
            workspace: {
                get frozen() {
                    return freeze.isFrozen();
                },
                get freezeReason() {
                    return freeze.getReason()?.kind ?? null;
                },
                onFreezeChange: listener => trackReturn(
                    freeze.onChanged(reason => listener(reason !== null, reason?.kind ?? null)),
                ),
                // Keyed by plugin id, so a plugin that re-registers replaces its own reader rather
                // than stacking a second one that reads into a store nobody owns any more.
                registerReloader: reload => {
                    const entry = { reload };
                    pluginReloader = entry;
                    const unregister = workspaceReload.registerReloader({
                        id: `plugin:${descriptor.plugin.id}`,
                        // A getter, read when a reload reports, for the same reason as the widget owner.
                        get label() {
                            return shownName();
                        },
                        reload,
                    });
                    return trackReturn(() => {
                        unregister();
                        if (pluginReloader === entry) {
                            pluginReloader = null;
                        }
                    });
                },
            },
            i18n: {
                get locale() {
                    return i18nStore.getLocale();
                },
                onLocaleChange: listener => {
                    let last = i18nStore.getLocale();
                    const disposer = i18nStore.subscribe(() => {
                        const next = i18nStore.getLocale();
                        if (next !== last) {
                            last = next;
                            listener(next);
                        }
                    });
                    return trackReturn(disposer);
                },
                formatNumber: (value, options) => i18nStore.getTranslator().formatNumber(value, options),
                formatDate: (value, options) => i18nStore.getTranslator().formatDate(value, options),
                formatList: (items, options) => i18nStore.getTranslator().formatList(items, options),
                createTranslator: bundle => createPluginTranslator(bundle),
            },
            agent: agent.service,
            tests: {
                protocolVersion: TEST_PROTOCOL_VERSION,
                register: definition => {
                    assertOwnedId(descriptor.plugin.id, definition.id, "test");
                    assertDeclaredTest(descriptor, definition.id);
                    // `ownerPluginId` is taken from the descriptor, never from the definition:
                    // a plugin must not be able to attribute its test to somebody else.
                    return trackReturn(testRegistry.register(definition, {
                        ownerPluginId: descriptor.plugin.id,
                        replaceExisting: true,
                    }));
                },
                registerMany: definitions => {
                    // Validate the whole batch before registering any of it, so a typo in the
                    // last definition does not leave the first half installed.
                    for (const definition of definitions) {
                        assertOwnedId(descriptor.plugin.id, definition.id, "test");
                        assertDeclaredTest(descriptor, definition.id);
                    }
                    return combine(definitions.map(definition => trackReturn(
                        testRegistry.register(definition, {
                            ownerPluginId: descriptor.plugin.id,
                            replaceExisting: true,
                        }),
                    )));
                },
            },
            textEditor: {
                // Purely imperative, exactly like `ui.panels`: no manifest `contributes` key
                // backs these. Nothing outside the open editor session needs to know a preview
                // exists, so a static declaration would be bookkeeping with no reader - and it
                // would have to be mirrored into the out-of-repo plugin registry's schema.
                registerLanguage: def => {
                    assertOwnedId(descriptor.plugin.id, def.id, "text editor language");
                    return trackReturn(ui.textEditor.registerLanguage(def));
                },
                registerPreview: def => {
                    assertOwnedId(descriptor.plugin.id, def.id, "text editor preview");
                    return trackReturn(ui.textEditor.registerPreview(def));
                },
                registerAction: def => {
                    assertOwnedId(descriptor.plugin.id, def.id, "text editor action");
                    return trackReturn(ui.textEditor.registerAction(def));
                },
            },
            ui: {
                panels: {
                    register: panel => registerPanel(panel as PanelDefinition),
                    registerMany: panels => combine(panels.map(panel => registerPanel(panel as PanelDefinition))),
                    show: panelId => ui.panels.show(panelId),
                    hide: panelId => ui.panels.hide(panelId),
                    toggle: panelId => ui.panels.toggle(panelId),
                    isVisible: panelId => ui.panels.isVisible(panelId),
                },
                actions: {
                    register: registerAction,
                    registerMany: actions => combine(actions.map(registerAction)),
                    registerGroup: group => {
                        assertOwnedId(descriptor.plugin.id, group.id, "action group");
                        const guarded = confineToOwnMenu(guardPluginActionGroup(descriptor.plugin.id, whenScope.group(group)));
                        ui.getStore().registerActionGroup(guarded);
                        if (readsContextKeys(group.actions) || readsContextKeys(group.items)) {
                            offeredByExpression.groups.set(group.id, guarded);
                        }
                        return trackReturn(() => {
                            offeredByExpression.groups.delete(group.id);
                            ui.getStore().unregisterActionGroup(group.id);
                        });
                    },
                },
                editors: {
                    // Opened tabs are deliberately not auto-closed on unload:
                    // they are user-visible state and force-closing is hostile UX.
                    open: (tab, groupId) => ui.editor.open(tab as any, groupId),
                    close: (tabId, groupId) => ui.getStore().closeEditorTabInGroup(tabId, groupId),
                },
                keybindings: {
                    register: keybinding => {
                        assertOwnedId(descriptor.plugin.id, keybinding.id, "keybinding");
                        return trackReturn(ui.keybindings.register(whenScope.keybinding(keybinding)));
                    },
                    registerMany: keybindings => {
                        for (const keybinding of keybindings) {
                            assertOwnedId(descriptor.plugin.id, keybinding.id, "keybinding");
                        }
                        return trackReturn(ui.keybindings.registerMany(keybindings.map(whenScope.keybinding)));
                    },
                },
                context: {
                    set: (key, value) => whenScope.set(key, value),
                },
                notifications: {
                    info: message => ui.notifications.info(message),
                    success: message => ui.notifications.success(message),
                    warning: message => ui.notifications.warning(message),
                    error: message => ui.notifications.error(message),
                },
            },
            widgets: {
                // What the registry holds is never the plugin's own module: the host calls a widget
                // back from the canvas, the properties panel, the docker bar and both context menus,
                // and every one of those hands over a live workspace service whose `getContext()`
                // reaches the service registry. `guardPluginWidgetModule` is the binding that stands
                // in front of all of them - see `pluginWidgetGuard`.
                register: module => {
                    assertDeclaredWidget(descriptor, module.type);
                    const guarded = guardWidget(module);
                    widgetModuleRegistry.register(guarded, widgetOwner);
                    return trackReturn(() => {
                        if (widgetModuleRegistry.get(module.type) === guarded) {
                            widgetModuleRegistry.unregister(module.type);
                        }
                    });
                },
                registerMany: modules => {
                    for (const module of modules) {
                        assertDeclaredWidget(descriptor, module.type);
                    }
                    return combine(modules.map(module => {
                        const guarded = guardWidget(module);
                        widgetModuleRegistry.register(guarded, widgetOwner);
                        return trackReturn(() => {
                            if (widgetModuleRegistry.get(module.type) === guarded) {
                                widgetModuleRegistry.unregister(module.type);
                            }
                        });
                    }));
                },
                get: type => describeWidgetType(widgetModuleRegistry.get(type)),
                list: () => widgetModuleRegistry.list().flatMap(module => {
                    const info = describeWidgetType(module);
                    return info ? [info] : [];
                }),
                has: type => widgetModuleRegistry.has(type),
            },
            inlineTextEffects: {
                register: def => {
                    const entry = normalizeInlineTextEffectDef(def, descriptor.plugin.id);
                    if (typeof entry === "string") {
                        throw new Error(entry);
                    }
                    assertDeclaredInlineTextEffect(descriptor, entry.id);
                    return trackReturn(inlineTextEffectRegistry.register(entry));
                },
                registerMany: defs => {
                    const entries = defs.map(def => {
                        const entry = normalizeInlineTextEffectDef(def, descriptor.plugin.id);
                        if (typeof entry === "string") {
                            throw new Error(entry);
                        }
                        assertDeclaredInlineTextEffect(descriptor, entry.id);
                        return entry;
                    });
                    return combine(entries.map(entry => trackReturn(inlineTextEffectRegistry.register(entry))));
                },
            },
            interface: {
                listSurfaces: () => uiDocument.getDocument().surfaces
                    // App surfaces only. A stage surface is a slot the engine fills - a dialogue
                    // box, a choice menu - and "go to the dialogue box" is not a place.
                    .filter(surface => surface.kind !== "stageSurface")
                    .map(surface => ({ id: surface.id, name: surface.name })),
                listGlobalFns: () => collectDeclaredBlueprintFns(localBlueprint.getBlueprintDocument())
                    .filter(decl => decl.owner.kind === "globalMain")
                    .map(decl => ({
                        fnRef: decl.fnRef,
                        name: decl.name,
                        params: decl.params.map(param => ({
                            pinId: param.pinId,
                            name: param.name,
                            valueType: param.valueType,
                        })),
                    })),
            },
            localization: {
                listKeys: () => {
                    // Undefined before the document has been read, which is a moment during
                    // startup rather than a project without keys - an empty list is the right
                    // answer to both, and a panel re-reads on reload like every other consumer.
                    const document = localization.getKeysIfLoaded();
                    return Object.entries(document?.keys ?? {})
                        .map(([name, definition]) => ({ name, sourceText: definition.sourceText }))
                        .sort((a, b) => a.name.localeCompare(b.name));
                },
                // Scoped to this plugin by the registry (`plugin:<id>/<word id>`), and taken back on
                // unload with everything else the plugin registered.
                registerWords: source => trackReturn(registerPluginWords(descriptor.plugin.id, shownName, source)),
            },
            story: {
                listStories: () => story.listStories().map(entry => ({
                    id: entry.id,
                    name: entry.name,
                })),
                listScenes: async storyId => {
                    const id = storyId.trim();
                    if (!id) {
                        return [];
                    }
                    // A story the author has not opened yet is not in memory;
                    // load it rather than reporting it as having no scenes.
                    const document = await story.loadStory(id);
                    return listSceneIdsInDocumentOrder(document).flatMap(sceneId => {
                        const scene = document.scenes[sceneId];
                        return scene
                            ? [{ id: scene.id, name: scene.name || scene.runtimeName || scene.id, storyId: id }]
                            : [];
                    });
                },
                actions: {
                    register: registration => {
                        assertOwnedId(descriptor.plugin.id, registration.id ?? "", "story action");
                        return trackReturn(story.registerPluginAction(registration, descriptor.plugin.id));
                    },
                    registerMany: registrations => combine(registrations.map(registration => {
                        assertOwnedId(descriptor.plugin.id, registration.id ?? "", "story action");
                        return trackReturn(story.registerPluginAction(registration, descriptor.plugin.id));
                    })),
                },
            },
            references: {
                list: listReferenceCandidates,
                active: () => activeReferenceOf(currentEditorTab()),
                onActiveChange: listener => {
                    const events = ui.getEvents?.();
                    if (!events) {
                        return () => undefined;
                    }
                    let last = referenceSignature(activeReferenceOf(currentEditorTab()));
                    const notify = () => {
                        const next = activeReferenceOf(currentEditorTab());
                        const signature = referenceSignature(next);
                        if (signature === last) {
                            return;
                        }
                        last = signature;
                        listener(next);
                    };
                    const unsubscribeLayout = events.on("editorLayoutChanged", notify);
                    const unsubscribeActivated = events.on("editorTabActivatedInGroup", notify);
                    return trackReturn(() => {
                        unsubscribeLayout();
                        unsubscribeActivated();
                    });
                },
                onQuote: listener => trackReturn(subscribeWorkspaceReferenceQuote(ctx, listener)),
            },
            voice: {
                /**
                 * Every recorded take, joined to the line it voices so the
                 * author recognises it by text rather than by unit id.
                 *
                 * A project with no voice configured yields an empty list, not
                 * an error: "no voice yet" is a normal state for a plugin panel
                 * offering to curate it.
                 */
                listUnits: async localeCode => {
                    const voice = ctx.services.get<VoiceService>(Services.Voice);
                    const locales = voice.getConfiguration().voicedLocales;
                    const wanted = localeCode?.trim()
                        ? locales.filter(entry => entry.code === localeCode.trim())
                        : locales;
                    if (wanted.length === 0) {
                        return [];
                    }
                    // Line text lives in the story documents, keyed by the same
                    // unit id the voice table uses.
                    const characters = ctx.services.get<CharacterService>(Services.Character);
                    // The row carries a character *id*; a plugin panel showing a
                    // UUID where a speaker's name belongs is unusable, so it is
                    // resolved here and falls back to the id only if the
                    // character was deleted.
                    const speakerName = (characterId: string | undefined): string | null => {
                        if (!characterId) {
                            return null;
                        }
                        return characters.getCharacter(characterId)?.profile.getName() || characterId;
                    };
                    const rowsByUnitId = new Map<string, { text: string; character: string | null }>();
                    for (const entry of story.listStories()) {
                        const document = await story.loadStory(entry.id);
                        for (const row of voice.extractRows(document)) {
                            rowsByUnitId.set(row.unitId, {
                                text: row.sourceText,
                                character: speakerName(row.characterId),
                            });
                        }
                    }
                    const units: PluginVoiceUnitEntry[] = [];
                    for (const locale of wanted) {
                        const document = await voice.loadDocument(locale.code);
                        for (const [unitId, unit] of Object.entries(document.units)) {
                            const line = rowsByUnitId.get(unitId);
                            units.push({
                                unitId,
                                locale: locale.code,
                                text: line?.text ?? "",
                                character: line?.character ?? null,
                                durationSec: unit.duration ?? null,
                            });
                        }
                    }
                    return units;
                },
            },
            blueprintNodes: {
                // Node defs are deliberately not auto-removed on unload: the
                // catalog enforces per-plugin ownership with replaceExisting
                // semantics, and removing defs would break open documents
                // that reference them.
                register: def => {
                    assertDeclaredBlueprintNode(descriptor, def.type);
                    blueprintNodes.register(toEditorBlueprintNodeDef(def, nodeGame), {
                        ownerPluginId: descriptor.plugin.id,
                        replaceExisting: true,
                    });
                },
                registerMany: defs => {
                    for (const def of defs) {
                        assertDeclaredBlueprintNode(descriptor, def.type);
                    }
                    blueprintNodes.registerMany(
                        defs.map(def => toEditorBlueprintNodeDef(def, nodeGame)),
                        {
                            ownerPluginId: descriptor.plugin.id,
                            replaceExisting: true,
                        },
                    );
                },
                registerDynamicSelectOptionsSource: (sourceId, provider) => {
                    const disposer = blueprintNodes.registerDynamicSelectOptionsSource(sourceId, provider, {
                        ownerPluginId: descriptor.plugin.id,
                        replaceExisting: true,
                    });
                    track(disposer);
                    return disposer;
                },
                notifyDynamicSelectOptionsChanged: () => blueprintNodes.notifyDynamicSelectOptionsChanged(),
            },
        },
    };

    return { app, dispose };
}
