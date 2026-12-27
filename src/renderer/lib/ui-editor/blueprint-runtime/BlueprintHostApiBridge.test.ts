import { describe, expect, it, vi } from "vitest";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement } from "@shared/types/ui-editor/document";
import type { AppearanceModel } from "@shared/types/ui-editor/appearance";
import { WidgetRuntimeStateStore } from "@/lib/ui-editor/runtime/appearance/WidgetRuntimeStateStore";
import { DEFAULT_SYSTEM_INTERACTION_SIGNALS } from "@/lib/ui-editor/runtime/appearance/SystemInteractionState";
import {
    resolveButtonVisualProps,
    resolveImageAppearanceTransitions,
    resolveImageRectangleLike,
} from "@/lib/ui-editor/runtime/appearance/AppearanceResolver";
import {
    createInitialButtonAppearance,
    createInitialImageAppearanceFromProps,
} from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";
import { LOCALE_STORAGE_KEY } from "@shared/types/localization";
import { ScopeStoreBridge } from "./ScopeStoreBridge";
import {
    PLAYER_PREFERENCE_KEYS,
    PLAYER_PREFERENCE_SPECS,
    RUNTIME_PREFERENCE_KEYS,
} from "@shared/types/preference";
import {
    createDevModeBlueprintHostApi,
    mergeWidgetPatch,
    type BlueprintGamePreferenceKey,
    type BlueprintGamePreferenceValue,
    type BlueprintSoundPlayInput,
    type CreateBlueprintHostApiRuntimeOptions,
    type DevModeWidgetRuntimePatch,
} from "./BlueprintHostApiBridge";
import {
    BLUEPRINT_GAME_CHARACTERS_STATE_KEY,
    BLUEPRINT_GAME_NAMETAG_STATE_KEY,
    BLUEPRINT_GAME_SPEAKER_COLOR_STATE_KEY,
    BLUEPRINT_GAME_TEXT_READ_STATE_KEY,
    BLUEPRINT_TEXT_READ_PERSISTENCE_KEY,
} from "@shared/types/blueprint/hostApi";
import { toBlueprintCharacterInfo } from "@shared/types/blueprint/characterInfo";
import type { BlueprintImageAsset } from "@shared/types/blueprint/valueTypes";
import { UI_FRAME_ELEMENT_TYPE } from "@shared/types/ui-editor/frame";
import { displayableMotionFromCurrent } from "@/lib/ui-editor/runtime/displayableMotion";
import { defaultButtonWidgetProps } from "@/lib/ui-editor/widget-modules/builtin/button/types";

function createDocument(): UIDocument {
    const imageProps = {
        fillType: "image",
        imageFill: { mode: "cover" as const, assetId: "old-image" },
    };
    return {
        schemaVersion: UI_DOCUMENT_SCHEMA_VERSION,
        id: "doc",
        name: "Doc",
        surfaces: [
            {
                id: "page",
                name: "Page",
                host: "app",
                kind: "appSurface",
                designSize: { width: 320, height: 180 },
                rootElementId: "root",
            },
            {
                id: "page-b",
                name: "Page B",
                host: "app",
                kind: "appSurface",
                designSize: { width: 320, height: 180 },
                rootElementId: "root-b",
            },
        ],
        elements: {
            root: {
                id: "root",
                type: "nl.root",
                parentId: null,
                childrenIds: ["slider", "image", "button", "frame"],
                layout: { x: 0, y: 0, width: 320, height: 180 },
            },
            slider: {
                id: "slider",
                type: "nl.slider",
                parentId: "root",
                childrenIds: [],
                layout: { x: 0, y: 0, width: 240, height: 40 },
                props: {
                    value: 20,
                    min: 0,
                    max: 100,
                    step: 5,
                    orientation: "horizontal",
                    trackElementId: null,
                    handleElementId: null,
                },
            },
            image: {
                id: "image",
                type: "nl.image",
                parentId: "root",
                childrenIds: [],
                layout: { x: 0, y: 48, width: 120, height: 80 },
                props: {
                    ...imageProps,
                    appearance: createInitialImageAppearanceFromProps(imageProps),
                },
            },
            button: {
                id: "button",
                type: "nl.button",
                parentId: "root",
                childrenIds: [],
                layout: { x: 132, y: 48, width: 120, height: 40 },
                props: {
                    ...defaultButtonWidgetProps,
                    label: "Go",
                    appearance: createInitialButtonAppearance(defaultButtonWidgetProps),
                },
            },
            frame: {
                id: "frame",
                type: UI_FRAME_ELEMENT_TYPE,
                parentId: "root",
                childrenIds: [],
                layout: { x: 0, y: 132, width: 160, height: 90 },
                props: {
                    targetSurfaceId: null,
                    params: {},
                    navigationMode: "static",
                },
            },
            "root-b": {
                id: "root-b",
                type: "nl.root",
                parentId: null,
                childrenIds: [],
                layout: { x: 0, y: 0, width: 320, height: 180 },
            },
        },
    };
}

/**
 * The element as the screen would draw it: the authored record under whatever the host has written.
 *
 * The host does not write onto the document - it cannot, since one element is drawn once per list
 * row and once per component placement, and the record is shared by all of them. So a test that
 * wants to see a write has to look where the write went.
 */
function drawnElement(document: UIDocument, elementId: string, patches: Record<string, DevModeWidgetRuntimePatch>): UIElement {
    const element = document.elements[elementId]!;
    return { ...element, props: { ...(element.props ?? {}), ...(patches[elementId]?.props ?? {}) } };
}

function resolvedImageAssetId(document: UIDocument, patches: Record<string, DevModeWidgetRuntimePatch>): string | null {
    if (!document.elements.image) {
        return null;
    }
    const image = drawnElement(document, "image", patches);
    const appearance = (image.props as { appearance?: AppearanceModel | null } | undefined)?.appearance;
    return resolveImageRectangleLike(image, appearance, {
        signals: DEFAULT_SYSTEM_INTERACTION_SIGNALS,
    }).imageFill?.assetId ?? null;
}

function createHostApi(options?: {
    document?: UIDocument;
    scope?: ScopeStoreBridge;
    runtimeScopeId?: string;
    pageProps?: Record<string, unknown>;
    frameParams?: Record<string, unknown>;
    onFrameEmit?: (eventName: string, data: unknown) => Promise<void> | void;
    onOpenSurface?: (surfaceId: string, props?: Record<string, unknown>) => Promise<void> | void;
    onQuitApplication?: () => Promise<void> | void;
    onWidgetPatch?: (elementId: string, patch: DevModeWidgetRuntimePatch) => void;
    readWidgetPatches?: () => Readonly<Record<string, DevModeWidgetRuntimePatch>> | undefined;
    onWriteSave?: (id: string, metadata: unknown, screenshot?: boolean) => Promise<void> | void;
    onLoadSave?: (id: string) => Promise<boolean> | boolean;
    onWriteAutoSave?: () => Promise<void> | void;
    onDeleteSave?: (id: string) => Promise<void> | void;
    onListSaveIds?: () => Promise<string[]> | string[];
    onGetSaveMetadata?: (id: string) => Promise<unknown> | unknown;
    onGetSavePreview?: (id: string) => Promise<BlueprintImageAsset | null> | BlueprintImageAsset | null;
    onGetNametag?: () => string | null;
    onIsCurrentTextRead?: () => boolean;
    onClearTextRead?: () => Promise<void> | void;
    onIsInGame?: () => boolean;
    onIsGameOverlay?: () => boolean;
    onQuitGame?: (surfaceId: string) => Promise<void> | void;
    onNext?: () => Promise<void> | void;
    onSkip?: () => Promise<void> | void;
    onShowDialog?: () => Promise<void> | void;
    onHideDialog?: () => Promise<void> | void;
    onToggleDialogDisplay?: () => Promise<void> | void;
    onSetSentenceSpeed?: (cps: number) => Promise<void> | void;
    onGetGamePreference?: (key: BlueprintGamePreferenceKey) => BlueprintGamePreferenceValue;
    onSetGamePreference?: (key: BlueprintGamePreferenceKey, value: BlueprintGamePreferenceValue) => Promise<void> | void;
    onPageBack?: () => Promise<void> | void;
    widgetRuntimeStore?: WidgetRuntimeStateStore;
    onPlaySound?: CreateBlueprintHostApiRuntimeOptions["onPlaySound"];
    onStopSound?: CreateBlueprintHostApiRuntimeOptions["onStopSound"];
    onSetSoundVolume?: CreateBlueprintHostApiRuntimeOptions["onSetSoundVolume"];
    onSeekSound?: CreateBlueprintHostApiRuntimeOptions["onSeekSound"];
    onIsSoundPlaying?: CreateBlueprintHostApiRuntimeOptions["onIsSoundPlaying"];
    onGetTrackVolume?: CreateBlueprintHostApiRuntimeOptions["onGetTrackVolume"];
    onSetTrackVolume?: CreateBlueprintHostApiRuntimeOptions["onSetTrackVolume"];
    audioTracks?: CreateBlueprintHostApiRuntimeOptions["audioTracks"];
    onSubscribeGamePreferences?: CreateBlueprintHostApiRuntimeOptions["onSubscribeGamePreferences"];
}) {
    return createDevModeBlueprintHostApi({
        document: options?.document ?? createDocument(),
        scope: options?.scope ?? new ScopeStoreBridge(),
        activeSurfaceId: "page",
        runtimeScopeId: options?.runtimeScopeId,
        pageProps: options?.pageProps,
        frameParams: options?.frameParams,
        onFrameEmit: options?.onFrameEmit,
        onWriteSave: options?.onWriteSave,
        onLoadSave: options?.onLoadSave,
        onWriteAutoSave: options?.onWriteAutoSave,
        onDeleteSave: options?.onDeleteSave,
        onListSaveIds: options?.onListSaveIds,
        onGetSaveMetadata: options?.onGetSaveMetadata,
        onGetSavePreview: options?.onGetSavePreview,
        onGetNametag: options?.onGetNametag,
        onIsCurrentTextRead: options?.onIsCurrentTextRead,
        onClearTextRead: options?.onClearTextRead,
        onIsInGame: options?.onIsInGame,
        onIsGameOverlay: options?.onIsGameOverlay,
        onQuitGame: options?.onQuitGame,
        onNext: options?.onNext,
        onSkip: options?.onSkip,
        onShowDialog: options?.onShowDialog,
        onHideDialog: options?.onHideDialog,
        onToggleDialogDisplay: options?.onToggleDialogDisplay,
        onSetSentenceSpeed: options?.onSetSentenceSpeed,
        onGetGamePreference: options?.onGetGamePreference,
        onSetGamePreference: options?.onSetGamePreference,
        onPlaySound: options?.onPlaySound,
        onStopSound: options?.onStopSound,
        onSetSoundVolume: options?.onSetSoundVolume,
        onSeekSound: options?.onSeekSound,
        onIsSoundPlaying: options?.onIsSoundPlaying,
        onGetTrackVolume: options?.onGetTrackVolume,
        onSetTrackVolume: options?.onSetTrackVolume,
        audioTracks: options?.audioTracks,
        onSubscribeGamePreferences: options?.onSubscribeGamePreferences,
        emit: () => undefined,
        onOpenSurface: options?.onOpenSurface ?? (() => undefined),
        onPageBack: options?.onPageBack ?? (() => undefined),
        onQuitApplication: options?.onQuitApplication,
        onWidgetPatch: options?.onWidgetPatch ?? (() => undefined),
        readWidgetPatches: options?.readWidgetPatches,
        widgetRuntimeStore: options?.widgetRuntimeStore ?? new WidgetRuntimeStateStore(),
    });
}

describe("createDevModeBlueprintHostApi frame scope", () => {
    it("tracks Frame target page changes as runtime patches so None can clear a runtime page", async () => {
        const onWidgetPatch = vi.fn();
        const document = createDocument();
        const hostApi = createHostApi({ document, onWidgetPatch });

        await hostApi.widget.setFrameProperties("frame", { targetSurfaceId: "page-b" });

        expect(hostApi.widget.getFrameProperties("frame").targetSurfaceId).toBe("page-b");
        expect(onWidgetPatch).toHaveBeenLastCalledWith("frame", expect.objectContaining({
            frame: expect.objectContaining({ targetSurfaceId: "page-b" }),
        }));

        await hostApi.widget.setFrameProperties("frame", { targetSurfaceId: null });

        expect(hostApi.widget.getFrameProperties("frame").targetSurfaceId).toBeNull();
        expect(onWidgetPatch).toHaveBeenLastCalledWith("frame", expect.objectContaining({
            frame: expect.objectContaining({ targetSurfaceId: null }),
        }));
    });

    it("exposes frame params and emits frame events through the parent callback", async () => {
        const onFrameEmit = vi.fn();
        const hostApi = createHostApi({
            frameParams: { tab: "audio", index: 2 },
            onFrameEmit,
        });

        expect(hostApi.frame.getParam("tab")).toBe("audio");
        expect(hostApi.frame.getParam("index")).toBe(2);
        expect(hostApi.frame.getParam("missing")).toBeNull();

        await hostApi.frame.emit(" page:selected ", { id: "settings" });
        await hostApi.frame.emit("   ", { ignored: true });

        expect(onFrameEmit).toHaveBeenCalledTimes(1);
        expect(onFrameEmit).toHaveBeenCalledWith("page:selected", { id: "settings" });
    });

    it("reads current Page props and passes props through page navigation", async () => {
        const opened: Array<{ surfaceId: string; props?: Record<string, unknown> }> = [];
        const closed: boolean[] = [];
        const quitApplication = vi.fn();
        const pageProps = { tab: "audio", nested: { muted: true } };
        const hostApi = createHostApi({
            pageProps,
            onQuitApplication: quitApplication,
            onOpenSurface: (surfaceId, props) => {
                opened.push({ surfaceId, props });
            },
            onPageBack: () => {
                closed.push(true);
            },
        });

        const currentProps = hostApi.navigation.getPageProps();
        expect(currentProps).toEqual(pageProps);
        expect(currentProps).not.toBe(pageProps);
        expect(hostApi.frame.getParam("tab")).toBe("audio");

        await hostApi.navigation.openSurface("page-b", { tab: "video", index: 2 });
        await hostApi.navigation.openSurface("page-b");
        await hostApi.navigation.openSurface("");

        expect(opened).toEqual([
            { surfaceId: "page-b", props: { tab: "video", index: 2 } },
            { surfaceId: "page-b", props: {} },
        ]);
        expect(closed).toEqual([true]);

        await hostApi.navigation.quitApplication();
        expect(quitApplication).toHaveBeenCalledTimes(1);
    });

    it("uses runtimeScopeId to isolate surface state between Frame instances", () => {
        const scope = new ScopeStoreBridge();
        const first = createHostApi({ scope, runtimeScopeId: "page/frame:first" });
        const second = createHostApi({ scope, runtimeScopeId: "page/frame:second" });

        first.state.set("surface", "count", 1);
        second.state.set("surface", "count", 2);

        expect(first.state.get("surface", "count")).toBe(1);
        expect(second.state.get("surface", "count")).toBe(2);
        expect(scope.getSurfaceStore("page").get("count")).toBeUndefined();
    });

    it("exposes Dialog game controls and nametag reads", async () => {
        const next = vi.fn();
        const skip = vi.fn();
        const quit = vi.fn();
        const dialogDisplayCalls: string[] = [];
        const cpsValues: number[] = [];
        const preferenceWrites: Array<{ key: BlueprintGamePreferenceKey; value: BlueprintGamePreferenceValue }> = [];
        const hostApi = createHostApi({
            onGetNametag: () => "Alice",
            onIsInGame: () => true,
            onIsGameOverlay: () => true,
            onQuitGame: quit,
            onNext: next,
            onSkip: skip,
            onShowDialog: () => {
                dialogDisplayCalls.push("show");
            },
            onHideDialog: () => {
                dialogDisplayCalls.push("hide");
            },
            onToggleDialogDisplay: () => {
                dialogDisplayCalls.push("toggle");
            },
            onSetSentenceSpeed: cps => {
                cpsValues.push(cps);
            },
            onGetGamePreference: key => {
                if (key === "cps") {
                    return 24;
                }
                if (key === "voiceEndMode") {
                    return "stop";
                }
                return key === "autoForward";
            },
            onSetGamePreference: (key, value) => {
                preferenceWrites.push({ key, value });
            },
        });

        expect(hostApi.game.getNametag()).toBe("Alice");
        expect(hostApi.game.isInGame()).toBe(true);
        expect(hostApi.game.isGameOverlay()).toBe(true);
        await hostApi.game.quit(" page-b ");
        await hostApi.game.next();
        await hostApi.game.skip();
        await hostApi.game.showDialog();
        await hostApi.game.hideDialog();
        await hostApi.game.toggleDialogDisplay();
        await hostApi.game.setSentenceSpeed(24);
        expect(hostApi.game.getPreference("cps")).toBe(24);
        expect(hostApi.game.getPreference("voiceEndMode")).toBe("stop");
        expect(hostApi.game.getPreference("autoForward")).toBe(true);
        await hostApi.game.setPreference("autoForward", true);
        await hostApi.game.setPreference("voiceVolume", 0.75);
        await hostApi.game.setPreference("voiceEndMode", "fade");

        expect(quit).toHaveBeenCalledWith("page-b");
        expect(next).toHaveBeenCalledTimes(1);
        expect(skip).toHaveBeenCalledTimes(1);
        expect(dialogDisplayCalls).toEqual(["show", "hide", "toggle"]);
        expect(cpsValues).toEqual([24]);
        expect(preferenceWrites).toEqual([
            { key: "autoForward", value: true },
            { key: "voiceVolume", value: 0.75 },
            { key: "voiceEndMode", value: "fade" },
        ]);
    });

    it("validates game preference keys and values", async () => {
        const preferenceWrites: Array<{ key: BlueprintGamePreferenceKey; value: BlueprintGamePreferenceValue }> = [];
        const hostApi = createHostApi({
            onGetGamePreference: key => key === "voiceEndMode" ? "none" : 1,
            onSetGamePreference: (key, value) => {
                preferenceWrites.push({ key, value });
            },
        });

        await hostApi.game.setPreference("skipDelay", 0);
        expect(hostApi.game.getPreference("voiceEndMode")).toBe("none");

        await expect(hostApi.game.setPreference("voiceEndMode", "hold" as BlueprintGamePreferenceValue)).rejects.toThrow(/voiceEndMode/);
        await expect(hostApi.game.setPreference("skipInterval", 0)).rejects.toThrow(/skipInterval/);
        await expect(hostApi.game.setPreference("autoForward", 1 as BlueprintGamePreferenceValue)).rejects.toThrow(/autoForward/);
        expect(() => hostApi.game.getPreference("unknown" as BlueprintGamePreferenceKey)).toThrow(/is not a game preference/);
        expect(preferenceWrites).toEqual([{ key: "skipDelay", value: 0 }]);
    });

    it("routes game save operations through callbacks with normalized ids", async () => {
        const writtenIds: string[] = [];
        const writtenMetadata: unknown[] = [];
        const writtenScreenshots: boolean[] = [];
        const loadedIds: string[] = [];
        const deletedIds: string[] = [];
        const metadata = ["route", { id: "a" }];
        const preview = { kind: "imageAsset" as const, assetId: "dev-mode-save-preview:slot-a" };
        const hostApi = createHostApi({
            onWriteSave: (id, value, screenshot) => {
                writtenIds.push(id);
                writtenMetadata.push(value);
                writtenScreenshots.push(screenshot === true);
            },
            onLoadSave: id => {
                loadedIds.push(id);
                return true;
            },
            onDeleteSave: id => {
                deletedIds.push(id);
            },
            onListSaveIds: () => ["slot-b", "slot-a"],
            onGetSaveMetadata: id => id === "slot-a" ? metadata : null,
            onGetSavePreview: id => id === "slot-a" ? preview : null,
        });

        await hostApi.game.writeSave(" slot-a ", metadata, true);
        await hostApi.game.loadSave(" slot-b ");
        await hostApi.game.deleteSave(" slot-a ");

        expect(writtenIds).toEqual(["slot-a"]);
        expect(writtenMetadata).toEqual([metadata]);
        expect(writtenScreenshots).toEqual([true]);
        expect(loadedIds).toEqual(["slot-b"]);
        expect(deletedIds).toEqual(["slot-a"]);
        expect(await hostApi.game.listSaveIds()).toEqual(["slot-b", "slot-a"]);
        expect(await hostApi.game.getSaveMetadata(" slot-a ")).toEqual(metadata);
        expect(await hostApi.game.getSavePreview(" slot-a ")).toEqual(preview);
    });

    it("falls back to global nametag state when no dialog callback is installed", () => {
        const scope = new ScopeStoreBridge();
        scope.globalSet(BLUEPRINT_GAME_NAMETAG_STATE_KEY, "Narrator");
        const hostApi = createHostApi({ scope });

        expect(hostApi.game.getNametag()).toBe("Narrator");
        expect(hostApi.game.isInGame()).toBe(false);
        expect(hostApi.game.isGameOverlay()).toBe(false);
    });

    it("reads current text read state from the callback or the mirrored global state", () => {
        expect(createHostApi().game.isCurrentTextRead()).toBe(false);
        expect(createHostApi({ onIsCurrentTextRead: () => true }).game.isCurrentTextRead()).toBe(true);

        const scope = new ScopeStoreBridge();
        const hostApi = createHostApi({ scope });
        expect(hostApi.game.isCurrentTextRead()).toBe(false);
        scope.globalSet(BLUEPRINT_GAME_TEXT_READ_STATE_KEY, true);
        expect(hostApi.game.isCurrentTextRead()).toBe(true);
    });

    it("clears text read via the callback, or wipes persistence directly without one", async () => {
        const cleared: boolean[] = [];
        await createHostApi({ onClearTextRead: () => { cleared.push(true); } }).game.clearTextRead();
        expect(cleared).toEqual([true]);

        const scope = new ScopeStoreBridge();
        scope.globalSet(BLUEPRINT_GAME_TEXT_READ_STATE_KEY, true);
        const hostApi = createHostApi({ scope });
        await hostApi.game.clearTextRead();
        expect(await scope.persistenceGetAsync(BLUEPRINT_TEXT_READ_PERSISTENCE_KEY)).toEqual([]);
        expect(hostApi.game.isCurrentTextRead()).toBe(false);
    });

    it("returns null for missing Dialog nametag values", () => {
        expect(createHostApi().game.getNametag()).toBeNull();
        expect(createHostApi({ onGetNametag: () => null }).game.getNametag()).toBeNull();
        expect(createHostApi({ onGetNametag: () => "" }).game.getNametag()).toBeNull();
        expect(createHostApi({ onGetNametag: () => "   " }).game.getNametag()).toBeNull();
    });

    it("observes ignored blueprint promises and keeps the original failure for awaiters", async () => {
        const scope = new ScopeStoreBridge();
        const failure = new Error("offline");
        const failures: string[] = [];
        const fail = async () => { throw failure; };
        scope.setPersistenceAdapter({
            getAll: async () => ({}), getValue: async () => null, setValue: fail,
            observeMutation(kind, key, start) {
                const result = start();
                void result.catch(() => failures.push(`${kind}/${key}`));
                return result;
            },
        });
        const api = createHostApi({ scope, onWriteSave: fail, onDeleteSave: fail, onWriteAutoSave: fail });
        void api.game.writeSave("slot");
        void api.game.writeAutoSave();
        await expect(api.game.writeAutoSave()).rejects.toBe(failure);
        void api.game.deleteSave("old");
        void api.persistence.set("theme", "navy");
        await expect(api.game.writeSave("wait")).rejects.toBe(failure);
        await expect(api.persistence.set("theme", "pink")).rejects.toBe(failure);
        expect(failures).toEqual(expect.arrayContaining(["save/slot", "delete/old", "set/theme", "save/wait"]));
    });

    it("reports background persistence failures and rejects awaited writes", async () => {
        const scope = new ScopeStoreBridge();
        const failure = new Error("Lost host reply");
        scope.setPersistenceAdapter({
            getAll: async () => ({}),
            getValue: async () => null,
            setValue: async () => { throw failure; },
        });
        const hostApi = createHostApi({ scope });
        const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
        try {
            hostApi.state.set("persistence", "theme", "dark");
            expect(scope.persistenceGet("theme")).toBe("dark");
            await expect(hostApi.persistence.set("theme", "light")).rejects.toBe(failure);
            expect(report).toHaveBeenCalledTimes(2);
            expect(report).toHaveBeenCalledWith("Failed to persist runtime state", failure);
        } finally {
            report.mockRestore();
        }
    });

    it("reconciles both synchronous and awaited blueprint writes with the host", async () => {
        const scope = new ScopeStoreBridge();
        const failure = new Error("Pending operation");
        const store = { theme: "navy", font: "normal" };
        const setValue = vi.fn().mockRejectedValue(failure);
        scope.setPersistenceAdapter({ getAll: async () => ({ ...store }), getValue: async () => store.theme, setValue });
        await scope.reloadPersistenceSnapshot();
        const api = createHostApi({ scope });
        const report = vi.spyOn(console, "error").mockImplementation(() => undefined);
        try {
            api.state.set("persistence", "theme", "yellow");
            expect(api.state.get("persistence", "theme")).toBe("yellow");
            await vi.waitFor(() => expect(report).toHaveBeenCalled());
            expect(api.state.get("persistence", "theme")).toBe("navy");
            await expect(api.persistence.set("theme", "pink")).rejects.toBe(failure);
            expect(api.state.get("persistence", "theme")).toBe("navy");
            expect(api.state.get("persistence", "font")).toBe("normal");
            expect(setValue).toHaveBeenCalledTimes(2);
        } finally {
            report.mockRestore();
        }
    });

    it("routes persistence get/set through the async store adapter", async () => {
        const scope = new ScopeStoreBridge();
        const store: Record<string, unknown> = { theme: "dark" };
        scope.setPersistenceAdapter({
            getAll: async () => ({ ...store }),
            getValue: async key => store[key],
            setValue: async (key, value) => {
                store[key] = value;
            },
        });
        const hostApi = createHostApi({ scope });

        expect(await hostApi.persistence.get("theme")).toBe("dark");

        await hostApi.persistence.set("theme", "light");

        expect(store.theme).toBe("light");
        expect(scope.getPersistenceSnapshot().get("theme")).toBe("light");
    });

    it("stores Slider value and range changes in runtime state without mutating the UI document", async () => {
        const document = createDocument();
        const hostApi = createHostApi({ document });

        expect(hostApi.widget.getSliderProperties("slider")).toMatchObject({
            value: 20,
            min: 0,
            max: 100,
            step: 5,
            normalizedValue: 0.2,
        });

        await hostApi.widget.setSliderProperties("slider", { value: 88 });

        expect(hostApi.widget.getSliderProperties("slider")).toMatchObject({
            value: 90,
            normalizedValue: 0.9,
        });
        expect((document.elements.slider?.props as Record<string, unknown>).value).toBe(20);

        await hostApi.widget.setSliderProperties("slider", { min: -10, max: 10, step: 4 });

        expect(hostApi.widget.getSliderProperties("slider")).toMatchObject({
            min: -10,
            max: 10,
            step: 4,
            value: 10,
            normalizedValue: 1,
        });
    });

    it("writes Button pointer changes through the default appearance cursor", async () => {
        const document = createDocument();
        const patches: Record<string, DevModeWidgetRuntimePatch> = {};
        const hostApi = createHostApi({
            document,
            onWidgetPatch: (elementId, patch) => {
                patches[elementId] = { ...(patches[elementId] ?? {}), ...patch };
            },
        });
        const authored = (document.elements.button!.props as { appearance: AppearanceModel }).appearance;

        expect(hostApi.widget.getButtonProperties("button").cursor).toBe("auto");

        await hostApi.widget.setButtonProperties("button", { cursor: "crosshair" });

        const button = drawnElement(document, "button", patches);
        const appearance = (button.props as { appearance: AppearanceModel }).appearance;
        const cursorGroup = appearance.variants[0]?.propertyGroups.find(group => group.key === "cursor");
        expect(hostApi.widget.getButtonProperties("button").cursor).toBe("crosshair");
        expect(cursorGroup?.rows[0]?.value).toBe("crosshair");
        expect(resolveButtonVisualProps(button, appearance, {
            signals: DEFAULT_SYSTEM_INTERACTION_SIGNALS,
        }).cursor).toBe("crosshair");
        // The authored record is left exactly as the author saved it. A running game editing the
        // project file is what writing onto the document amounted to.
        expect(authored.variants[0]?.propertyGroups.find(group => group.key === "cursor")?.rows[0]?.value)
            .not.toBe("crosshair");
    });

    it("reads and writes ImageAsset values while accepting legacy assetId patches", async () => {
        const document = createDocument();
        const patches: Record<string, DevModeWidgetRuntimePatch> = {};
        const hostApi = createHostApi({
            document,
            onWidgetPatch: (elementId, patch) => {
                patches[elementId] = {
                    ...(patches[elementId] ?? {}),
                    ...patch,
                    props: { ...(patches[elementId]?.props ?? {}), ...(patch.props ?? {}) },
                };
            },
        });
        const authoredFill = { ...(document.elements.image!.props!.imageFill as Record<string, unknown>) };

        expect(hostApi.widget.getImageProperties("image").asset).toEqual({
            kind: "imageAsset",
            assetId: "old-image",
        });
        expect(hostApi.widget.getImageProperties("image")).toMatchObject({
            fitMode: "cover",
            cropRect: { leftPct: 0, topPct: 0, widthPct: 100, heightPct: 100 },
            flipX: false,
            flipY: false,
        });

        await hostApi.widget.setImageProperties("image", {
            asset: { kind: "imageAsset", assetId: "new-image" },
        });
        expect((drawnElement(document, "image", patches).props?.imageFill as Record<string, unknown>).assetId)
            .toBe("new-image");
        expect(resolvedImageAssetId(document, patches)).toBe("new-image");

        await hostApi.widget.setImageProperties("image", {
            fitMode: "contain",
            cropRect: { leftPct: 5, topPct: 6, widthPct: 70, heightPct: 80 },
            flipX: true,
            flipY: true,
        });
        const drawn = drawnElement(document, "image", patches);
        expect(drawn.props?.imageFill).toMatchObject({
            mode: "contain",
            cropPlacement: { leftPct: 5, topPct: 6, widthPct: 70, heightPct: 80 },
        });
        expect(drawn.props?.imageFlipX).toBe(true);
        expect(drawn.props?.imageFlipY).toBe(true);
        expect(hostApi.widget.getImageProperties("image")).toMatchObject({
            fitMode: "contain",
            cropRect: { leftPct: 5, topPct: 6, widthPct: 70, heightPct: 80 },
            flipX: true,
            flipY: true,
        });

        await hostApi.widget.setImageProperties("image", { asset: null });
        expect((drawnElement(document, "image", patches).props?.imageFill as Record<string, unknown>).assetId)
            .toBeNull();
        expect(resolvedImageAssetId(document, patches)).toBeNull();

        await hostApi.widget.setImageProperties("image", { assetId: "legacy-image" });
        expect(hostApi.widget.getImageProperties("image").asset).toEqual({
            kind: "imageAsset",
            assetId: "legacy-image",
        });
        expect(resolvedImageAssetId(document, patches)).toBe("legacy-image");
        // Nothing of any of that reached the authored record.
        expect(document.elements.image!.props!.imageFill).toEqual(authoredFill);
    });

    it("a rebuilt drawing sees what the previous one painted", async () => {
        // The dialog box is torn down and rebuilt whenever the gap between two lines outlives the
        // engine's replacement grace, and the surface builds a fresh host API for the new box while
        // the writes the old one made are still on screen. Every setter checks the value it is given
        // against what the drawing currently shows and writes nothing when they agree, so a host API
        // that started from the authored record instead of from the screen skipped exactly the
        // writes that put an element *back* to its authored value. The shipped defect was the
        // previous speaker's avatar sitting on a narration line: narration asks for no avatar, no
        // avatar is what the widget was authored with, and the write that would have cleared the
        // face was dropped as a no-op.
        const imageProps = { fillType: "image", imageFill: { mode: "cover" as const, assetId: null } };
        const document = createDocument();
        document.elements.image = {
            ...document.elements.image!,
            props: { ...imageProps, appearance: createInitialImageAppearanceFromProps(imageProps) },
        };
        const patches: Record<string, DevModeWidgetRuntimePatch> = {};
        const onWidgetPatch = (elementId: string, patch: DevModeWidgetRuntimePatch) => {
            patches[elementId] = mergeWidgetPatch(patches[elementId], patch);
        };
        const readWidgetPatches = () => patches;

        const speaking = createHostApi({ document, onWidgetPatch, readWidgetPatches });
        await speaking.widget.setImageProperties("image", {
            asset: { kind: "imageAsset", assetId: "avatar-a" },
        });
        expect(resolvedImageAssetId(document, patches)).toBe("avatar-a");

        const rebuilt = createHostApi({ document, onWidgetPatch, readWidgetPatches });
        expect(rebuilt.widget.getImageProperties("image").asset).toEqual({
            kind: "imageAsset",
            assetId: "avatar-a",
        });
        await rebuilt.widget.setImageProperties("image", { asset: null });
        expect(resolvedImageAssetId(document, patches)).toBeNull();
    });

    it("two host APIs on one scope read each other's writes, whichever was built first", async () => {
        // The shape of the key-press defect. A page's pointer-driven graphs ran on one host API and
        // the page's key actions on another the game had built beside it, for the same scope, when
        // the page opened. Each kept its own copy of what it had painted, so an Escape handler asking
        // whether the viewer was open read the copy taken before anybody had clicked - `false`, with
        // the viewer on screen - and the page closed under the player instead of the viewer.
        const document = createDocument();
        document.elements.image = { ...document.elements.image!, layout: { ...document.elements.image!.layout, visible: false } };
        const patches: Record<string, DevModeWidgetRuntimePatch> = {};
        const onWidgetPatch = (elementId: string, patch: DevModeWidgetRuntimePatch) => {
            patches[elementId] = mergeWidgetPatch(patches[elementId], patch);
        };
        const readWidgetPatches = () => patches;

        const keys = createHostApi({ document, onWidgetPatch, readWidgetPatches });
        const pointer = createHostApi({ document, onWidgetPatch, readWidgetPatches });

        await pointer.widget.setVisible("image", true);
        expect(keys.widget.getCommonProperties("image").visible).toBe(true);
        expect(keys.widget.getDisplayableProperties("image").visible).toBe(true);

        // And back the other way, through the setter's own "did this change?" guard: the key side
        // closing the viewer has to be a real write, not a no-op measured against a stale copy.
        await keys.widget.setVisible("image", false);
        expect(pointer.widget.getCommonProperties("image").visible).toBe(false);
        expect(patches.image?.visible).toBe(false);
    });

    it.each([
        ["a table shared with the host", true],
        ["a host API's own table", false],
    ])("a write that leaves the drawing as it is neither reaches the host nor redraws (%s)", async (_label, shared) => {
        // A quick menu polling the skip state set the indicator's visibility every quarter of a
        // second whether it had changed or not, and every one of those writes redrew the game.
        const patches: Record<string, DevModeWidgetRuntimePatch> = {};
        const onWidgetPatch = vi.fn((elementId: string, patch: DevModeWidgetRuntimePatch) => {
            patches[elementId] = mergeWidgetPatch(patches[elementId], patch);
        });
        const store = new WidgetRuntimeStateStore();
        const redraws = vi.fn();
        store.subscribeRuntimePatches(redraws);
        const hostApi = createHostApi({
            onWidgetPatch,
            readWidgetPatches: shared ? () => patches : undefined,
            widgetRuntimeStore: store,
        });

        await hostApi.widget.setVisible("image", false);
        await hostApi.widget.setVisible("image", false);
        await hostApi.widget.setVisible("image", false);
        expect(onWidgetPatch).toHaveBeenCalledTimes(1);
        expect(redraws).toHaveBeenCalledTimes(1);

        await hostApi.widget.setVisible("image", true);
        expect(onWidgetPatch).toHaveBeenCalledTimes(2);
        expect(redraws).toHaveBeenCalledTimes(2);
        expect(hostApi.widget.getCommonProperties("image").visible).toBe(true);
    });

    it("supports Image appearance variant overrides", async () => {
        const store = new WidgetRuntimeStateStore();
        const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });
        const defaultVariantId = hostApi.widget.getCommonProperties("image").variantId;

        expect(defaultVariantId).toBeTruthy();

        await hostApi.widget.setVariant("image", defaultVariantId);
        expect(store.getVariantOverride("scope\0image")).toBe(defaultVariantId);

        await hostApi.widget.setVariant("image", null);
        expect(store.getVariantOverride("scope\0image")).toBeNull();
    });

    it("keeps authored layout opacity as the default Displayable opacity", () => {
        const document = createDocument();
        document.elements.image!.layout.opacity = 0.4;
        const hostApi = createHostApi({ document });

        expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(0.4);
    });

    it("uses one effective Displayable opacity for Variant opacity and waits when requested", async () => {
        vi.useFakeTimers();
        try {
            const document = createDocument();
            const image = document.elements.image!;
            const appearance = (image.props as { appearance: AppearanceModel }).appearance;
            const defaultVariant = appearance.variants[0]!;
            const transparentVariant = {
                ...defaultVariant,
                id: "transparent",
                name: "Transparent",
                propertyGroups: defaultVariant.propertyGroups.map(group =>
                    group.key === "transformOpacity"
                        ? {
                              ...group,
                              rows: [{ conditions: null, value: 0 }],
                              transition: {
                                  type: "tween" as const,
                                  durationMs: 25,
                                  delayMs: 5,
                                  easing: "linear" as const,
                              },
                          }
                        : group,
                ),
            };
            appearance.variants = [...appearance.variants, transparentVariant];
            const store = new WidgetRuntimeStateStore();
            const onWidgetPatch = vi.fn();
            const hostApi = createHostApi({
                document,
                widgetRuntimeStore: store,
                runtimeScopeId: "scope",
                onWidgetPatch,
            });

            expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(1);

            const pending = hostApi.widget.setVariant("image", "transparent", { waitForTransition: true });
            expect(store.getVariantOverride("scope\0image")).toBe("transparent");
            expect(onWidgetPatch).not.toHaveBeenCalled();
            expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(0);
            expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
                target: { opacity: [1, 0] },
                transition: {
                    type: "tween",
                    durationMs: 25,
                    delayMs: 5,
                    easing: "linear",
                },
                resetOnComplete: true,
            });

            await vi.advanceTimersByTimeAsync(30);
            await pending;
        } finally {
            vi.useRealTimers();
        }
    });

    it("lets a held opacity animation replace a transparent Variant opacity", async () => {
        const document = createDocument();
        const image = document.elements.image!;
        const appearance = (image.props as { appearance: AppearanceModel }).appearance;
        const defaultVariant = appearance.variants[0]!;
        const transparentVariant = {
            ...defaultVariant,
            id: "transparent",
            name: "Transparent",
            propertyGroups: defaultVariant.propertyGroups.map(group =>
                group.key === "transformOpacity"
                    ? {
                          ...group,
                          rows: [{ conditions: null, value: 0 }],
                      }
                    : group,
            ),
        };
        appearance.variants = [...appearance.variants, transparentVariant];
        const store = new WidgetRuntimeStateStore();
        const onWidgetPatch = vi.fn();
        const hostApi = createHostApi({
            document,
            widgetRuntimeStore: store,
            runtimeScopeId: "scope",
            onWidgetPatch,
        });

        await hostApi.widget.setDisplayableProperties("image", { opacity: 0.75 });
        expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(0.75);
        onWidgetPatch.mockClear();

        await hostApi.widget.setVariant("image", "transparent");

        expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(0);
        expect(onWidgetPatch).toHaveBeenLastCalledWith("image", {
            layout: {},
        });

        await hostApi.widget.animateDisplayable("image", {
            target: { opacity: displayableMotionFromCurrent(1) },
            transition: { type: "tween", durationMs: 0, easing: "easeOut" },
            resetOnComplete: false,
        });

        expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(1);
        expect(onWidgetPatch).toHaveBeenLastCalledWith("image", {
            layout: { opacity: 1 },
        });
        // Held motions commit into the layout patch and release the one-shot motion slot.
        expect(store.getDisplayableMotion("scope\0image")).toBeNull();
    });

    it("commits held Displayable opacity only after natural animation completion", async () => {
        vi.useFakeTimers();
        try {
            const store = new WidgetRuntimeStateStore();
            const onWidgetPatch = vi.fn();
            const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope", onWidgetPatch });
            await hostApi.widget.setDisplayableProperties("image", { opacity: 0 });
            onWidgetPatch.mockClear();

            const animation = hostApi.widget.animateDisplayable("image", {
                target: { opacity: [0, 1] },
                transition: { type: "tween", durationMs: 100, delayMs: 0, easing: "linear" },
                resetOnComplete: false,
            });

            await vi.advanceTimersByTimeAsync(16);
            expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
                target: { opacity: [0, 1] },
            });
            expect(onWidgetPatch).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(83);
            expect(onWidgetPatch).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(1);
            await expect(animation).resolves.toMatchObject({
                target: { opacity: [0, 1] },
            });
            expect(onWidgetPatch).toHaveBeenLastCalledWith("image", {
                layout: { opacity: 1 },
            });
            expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("treats Image Variant fill opacity as Displayable opacity without hiding the inner image fill", async () => {
        const document = createDocument();
        const image = document.elements.image!;
        const appearance = (image.props as { appearance: AppearanceModel }).appearance;
        const defaultVariant = appearance.variants[0]!;
        const transparentVariant = {
            ...defaultVariant,
            id: "transparent-fill",
            name: "Transparent Fill",
            propertyGroups: defaultVariant.propertyGroups.map(group =>
                group.key === "fillOpacity"
                    ? {
                          ...group,
                          rows: [{ conditions: null, value: 0 }],
                          transition: {
                              type: "tween" as const,
                              durationMs: 120,
                              delayMs: 0,
                              easing: "linear" as const,
                          },
                      }
                    : group,
            ),
        };
        appearance.variants = [...appearance.variants, transparentVariant];
        const store = new WidgetRuntimeStateStore();
        const onWidgetPatch = vi.fn();
        const hostApi = createHostApi({
            document,
            widgetRuntimeStore: store,
            runtimeScopeId: "scope",
            onWidgetPatch,
        });

        expect(
            resolveImageRectangleLike(image, appearance, {
                variantOverrideId: "transparent-fill",
                signals: DEFAULT_SYSTEM_INTERACTION_SIGNALS,
            }).fillOpacity,
        ).toBe(1);
        expect(
            resolveImageAppearanceTransitions(appearance, {
                variantOverrideId: "transparent-fill",
                signals: DEFAULT_SYSTEM_INTERACTION_SIGNALS,
            }).fillOpacity,
        ).toBeUndefined();

        await hostApi.widget.setVariant("image", "transparent-fill");

        expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(0);
        expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
            target: { opacity: [1, 0] },
            transition: {
                type: "tween",
                durationMs: 120,
                delayMs: 0,
                easing: "linear",
            },
            resetOnComplete: true,
        });

        await hostApi.widget.animateDisplayable("image", {
            target: { opacity: [0, 1] },
            transition: { type: "tween", durationMs: 0, easing: "easeOut" },
            resetOnComplete: false,
        });

        expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(1);
        expect(onWidgetPatch).toHaveBeenLastCalledWith("image", {
            layout: { opacity: 1 },
        });
    });

    it("starts an Image Variant's fade from the fill opacity its default look was drawn at", async () => {
        const document = createDocument();
        const image = document.elements.image!;
        const appearance = (image.props as { appearance: AppearanceModel }).appearance;
        const withFillOpacity = (value: number) => appearance.variants[0]!.propertyGroups.map(group =>
            group.key === "fillOpacity"
                ? {
                      ...group,
                      rows: [{ conditions: null, value }],
                      transition: { type: "tween" as const, durationMs: 120, delayMs: 0, easing: "linear" as const },
                  }
                : group,
        );
        appearance.variants = [
            { ...appearance.variants[0]!, propertyGroups: withFillOpacity(0.5) },
            { ...appearance.variants[0]!, id: "dim", name: "Dim", propertyGroups: withFillOpacity(0.2) },
        ];
        const store = new WidgetRuntimeStateStore();
        const hostApi = createHostApi({ document, widgetRuntimeStore: store, runtimeScopeId: "scope" });

        await hostApi.widget.setVariant("image", "dim");
        expect(store.getDisplayableMotion("scope\0image")?.target).toEqual({ opacity: [0.5, 0.2] });

        // Back at rest the picture carries 0.5 itself, so the Displayable starts at 0.2 over 0.5.
        await hostApi.widget.setVariant("image", null);
        expect(store.getDisplayableMotion("scope\0image")?.target).toEqual({ opacity: [0.4, 1] });
    });

    it("treats Image color fill opacity as chrome background opacity", async () => {
        const document = createDocument();
        const image = document.elements.image!;
        const colorImageProps = {
            backgroundColor: "#ff0000",
            fillType: "color",
            fillOpacity: 1,
            fillVisible: true,
            imageFill: { mode: "cover" as const, assetId: null },
        };
        image.props = {
            ...image.props,
            ...colorImageProps,
            appearance: createInitialImageAppearanceFromProps(colorImageProps),
        };
        const appearance = (image.props as { appearance: AppearanceModel }).appearance;
        const defaultVariant = appearance.variants[0]!;
        const transparentColorVariant = {
            ...defaultVariant,
            id: "transparent-color",
            name: "Transparent Color",
            propertyGroups: defaultVariant.propertyGroups.map(group => {
                if (group.key === "fillType") {
                    return { ...group, rows: [{ conditions: null, value: "color" }] };
                }
                if (group.key === "fillOpacity") {
                    return {
                        ...group,
                        rows: [{ conditions: null, value: 0.25 }],
                        transition: {
                            type: "tween" as const,
                            durationMs: 120,
                            delayMs: 0,
                            easing: "linear" as const,
                        },
                    };
                }
                return group;
            }),
        };
        appearance.variants = [...appearance.variants, transparentColorVariant];

        const resolved = resolveImageRectangleLike(image, appearance, {
            variantOverrideId: "transparent-color",
            signals: DEFAULT_SYSTEM_INTERACTION_SIGNALS,
        });

        expect(resolved.fillType).toBe("color");
        expect(resolved.fillOpacity).toBe(0.25);
        expect(
            resolveImageAppearanceTransitions(
                appearance,
                {
                    variantOverrideId: "transparent-color",
                    signals: DEFAULT_SYSTEM_INTERACTION_SIGNALS,
                },
                resolved,
            ).fillOpacity,
        ).toMatchObject({ durationMs: 120 });

        const store = new WidgetRuntimeStateStore();
        const hostApi = createHostApi({
            document,
            widgetRuntimeStore: store,
            runtimeScopeId: "scope",
        });

        await hostApi.widget.setVariant("image", "transparent-color");

        expect(hostApi.widget.getDisplayableProperties("image").opacity).toBe(1);
        expect(store.getDisplayableMotion("scope\0image")).toBeNull();
    });

    it("keeps Image Variant from overriding the Default image fill mode", () => {
        const document = createDocument();
        const image = document.elements.image!;
        const appearance = (image.props as { appearance: AppearanceModel }).appearance;
        const defaultVariant = appearance.variants[0]!;
        defaultVariant.propertyGroups = defaultVariant.propertyGroups.map(group =>
            group.key === "imageFill"
                ? {
                      ...group,
                      rows: [
                          {
                              conditions: null,
                              value: {
                                  mode: "contain",
                                  assetId: "asset-1",
                              },
                          },
                      ],
                  }
                : group,
        );
        const cropVariant = {
            ...defaultVariant,
            id: "transparent-with-stale-crop",
            name: "Transparent With Stale Crop",
            propertyGroups: defaultVariant.propertyGroups.map(group =>
                group.key === "imageFill"
                    ? {
                          ...group,
                          rows: [
                              {
                                  conditions: null,
                                  value: {
                                      mode: "crop",
                                      assetId: "asset-1",
                                      cropPlacement: {
                                          leftPct: 0,
                                          topPct: 0,
                                          widthPct: 100,
                                          heightPct: 100,
                                      },
                                  },
                              },
                          ],
                      }
                    : group,
            ),
        };
        appearance.variants = [defaultVariant, cropVariant];

        expect(
            resolveImageRectangleLike(image, appearance, {
                variantOverrideId: "transparent-with-stale-crop",
                signals: DEFAULT_SYSTEM_INTERACTION_SIGNALS,
            }).imageFill,
        ).toMatchObject({
            mode: "contain",
            assetId: "asset-1",
        });
    });

    it("stores Displayable property changes as runtime patches", async () => {
        const document = createDocument();
        const onWidgetPatch = vi.fn();
        const store = new WidgetRuntimeStateStore();
        const hostApi = createHostApi({ document, onWidgetPatch, widgetRuntimeStore: store, runtimeScopeId: "scope" });

        expect(hostApi.widget.getDisplayableProperties("image")).toMatchObject({
            position: { x: 0, y: 48 },
            offset: { x: 0, y: 0 },
            size: { width: 120, height: 80 },
            rotation: 0,
            opacity: 1,
            display: true,
            visible: true,
        });

        await hostApi.widget.setDisplayableProperties("image", {
            x: 12,
            width: 160,
            rotation: 15,
            opacity: 0.5,
            display: false,
            visible: false,
        });

        expect(document.elements.image?.layout).toMatchObject({ x: 0, y: 48, width: 120, height: 80 });
        expect(onWidgetPatch).toHaveBeenCalledWith("image", {
            layout: { x: 12, width: 160, rotation: 15, opacity: 0.5 },
            display: false,
            visible: false,
        });
        expect(hostApi.widget.getDisplayableProperties("image")).toMatchObject({
            position: { x: 12, y: 48 },
            size: { width: 160, height: 80 },
            bounds: { x: 12, y: 48, width: 160, height: 80 },
            rotation: 15,
            opacity: 0.5,
            display: false,
            visible: false,
        });

        await hostApi.widget.setDisplayableProperties("image", {
            offsetX: 24,
            offsetY: -12,
        });

        // Persistent offsets live in the base transform, not the one-shot motion slot.
        expect(store.getDisplayableMotion("scope\0image")).toBeNull();
        expect(store.getDisplayableBaseTransform("scope\0image")).toMatchObject({
            offsetX: 24,
            offsetY: -12,
        });
        expect(hostApi.widget.getDisplayableProperties("image")).toMatchObject({
            position: { x: 12, y: 48 },
            offset: { x: 24, y: -12 },
        });
    });

    it("reads and writes nested Displayable x/y in surface coordinates", async () => {
        const document = createDocument();
        document.elements.root!.childrenIds = ["slider", "panel", "frame"];
        document.elements.panel = {
            id: "panel",
            type: "nl.container",
            parentId: "root",
            childrenIds: ["image"],
            layout: { x: 30, y: 20, width: 200, height: 100 },
        };
        document.elements.image!.parentId = "panel";
        document.elements.image!.layout = { x: 5, y: 7, width: 120, height: 80 };
        const onWidgetPatch = vi.fn();
        const hostApi = createHostApi({ document, onWidgetPatch });

        expect(hostApi.widget.getDisplayableProperties("image")).toMatchObject({
            position: { x: 35, y: 27 },
            bounds: { x: 35, y: 27, width: 120, height: 80 },
        });

        await hostApi.widget.setDisplayableProperties("image", { x: 80, y: 90 });

        expect(onWidgetPatch).toHaveBeenLastCalledWith("image", {
            layout: { x: 50, y: 70 },
        });
        expect(hostApi.widget.getDisplayableProperties("image")).toMatchObject({
            position: { x: 80, y: 90 },
            bounds: { x: 80, y: 90, width: 120, height: 80 },
        });

        await hostApi.widget.setDisplayableProperties("panel", { x: 42, y: 24 });

        expect(onWidgetPatch).toHaveBeenLastCalledWith("panel", {
            layout: { x: 42, y: 24 },
        });
        expect(hostApi.widget.getDisplayableProperties("image").position).toEqual({ x: 92, y: 94 });
    });

    it("notifies runtime patch subscribers when Displayable properties change", async () => {
        const store = new WidgetRuntimeStateStore();
        const onRuntimePatch = vi.fn();
        store.subscribeRuntimePatches(onRuntimePatch);
        const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });

        await hostApi.widget.setDisplayableProperties("image", { display: false });

        expect(onRuntimePatch).toHaveBeenCalledTimes(1);
    });

    it("resolves Displayable properties for component definition elements", async () => {
        const document = createDocument();
        document.components = [
            {
                id: "component",
                name: "Component",
                rootElementId: "component-container",
                elements: {
                    "component-container": {
                        id: "component-container",
                        type: "nl.container",
                        parentId: null,
                        childrenIds: [],
                        layout: { x: 4, y: 8, width: 160, height: 80 },
                    },
                },
            },
        ];
        const onWidgetPatch = vi.fn();
        const hostApi = createHostApi({ document, onWidgetPatch });

        expect(hostApi.widget.getDisplayableProperties("component-container").position).toEqual({ x: 4, y: 8 });

        await hostApi.widget.setDisplayableProperties("component-container", { display: false });

        expect(onWidgetPatch).toHaveBeenLastCalledWith("component-container", expect.objectContaining({
            display: false,
        }));
        expect(hostApi.widget.getDisplayableProperties("component-container").display).toBe(false);
    });

    it("stores and clears Displayable animation requests in runtime state", async () => {
        const store = new WidgetRuntimeStateStore();
        const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });

        const motion = await hostApi.widget.animateDisplayable("image", {
            target: { opacity: [0, 1] },
            transition: { type: "tween", durationMs: 0, easing: "linear" },
            resetOnComplete: true,
        });

        expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
            target: { opacity: [0, 1] },
            transition: { type: "tween", durationMs: 0, easing: "linear" },
            resetOnComplete: true,
        });

        await hostApi.widget.stopDisplayableAnimation(motion.id);

        expect(store.getDisplayableMotion("scope\0image")).toBeNull();
    });

    it("registers explicit Displayable keyframes before waiting for the animation start frame", async () => {
        vi.useFakeTimers();
        const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
        const rafCallbacks: Array<(time: number) => void> = [];
        Object.defineProperty(globalThis, "window", {
            configurable: true,
            value: {
                requestAnimationFrame: (callback: (time: number) => void) => {
                    rafCallbacks.push(callback);
                    return rafCallbacks.length;
                },
            },
        });
        try {
            const store = new WidgetRuntimeStateStore();
            const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });

            const animation = hostApi.widget.animateDisplayable("image", {
                id: "animation:prepaint",
                target: { x: [-500, 0] },
                transition: { type: "tween", durationMs: 100, delayMs: 0, easing: "linear" },
                resetOnComplete: true,
            });

            expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
                id: "animation:prepaint",
                target: { x: [-500, 0] },
            });
            expect(rafCallbacks).toHaveLength(1);

            rafCallbacks.shift()?.(0);
            expect(rafCallbacks).toHaveLength(1);
            rafCallbacks.shift()?.(16);
            await Promise.resolve();
            await vi.advanceTimersByTimeAsync(200);

            await expect(animation).resolves.toMatchObject({ id: "animation:prepaint" });
        } finally {
            if (originalWindowDescriptor) {
                Object.defineProperty(globalThis, "window", originalWindowDescriptor);
            } else {
                delete (globalThis as { window?: unknown }).window;
            }
            vi.useRealTimers();
        }
    });

    it("waits for Displayable animation duration before resolving", async () => {
        vi.useFakeTimers();
        try {
            const store = new WidgetRuntimeStateStore();
            const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });
            let resolved = false;
            const animation = hostApi.widget.animateDisplayable("image", {
                target: { opacity: [0, 1] },
                transition: { type: "tween", durationMs: 120, delayMs: 30, easing: "linear" },
                resetOnComplete: true,
            }).then(result => {
                resolved = true;
                return result;
            });

            await vi.advanceTimersByTimeAsync(16);
            expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
                target: { opacity: [0, 1] },
                transition: { type: "tween", durationMs: 120, delayMs: 30, easing: "linear" },
            });
            await vi.advanceTimersByTimeAsync(283);
            expect(resolved).toBe(false);
            await vi.advanceTimersByTimeAsync(1);
            await expect(animation).resolves.toMatchObject({
                target: { opacity: [0, 1] },
            });
            expect(resolved).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("commits held Displayable x layout after natural animation completion", async () => {
        vi.useFakeTimers();
        try {
            const store = new WidgetRuntimeStateStore();
            const onWidgetPatch = vi.fn();
            const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope", onWidgetPatch });
            const animation = hostApi.widget.animateDisplayable("image", {
                target: { x: [0, 100] },
                transition: { type: "tween", durationMs: 100, delayMs: 0, easing: "linear" },
                resetOnComplete: false,
                commitLayoutOnComplete: { x: 100 },
            });

            await vi.advanceTimersByTimeAsync(16);
            expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
                target: { x: [0, 100] },
            });
            expect(onWidgetPatch).not.toHaveBeenCalled();

            await vi.advanceTimersByTimeAsync(100);
            await expect(animation).resolves.toMatchObject({
                target: { x: [0, 100] },
            });

            expect(store.getDisplayableMotion("scope\0image")).toBeNull();
            expect(onWidgetPatch).toHaveBeenLastCalledWith("image", {
                layout: { x: 100 },
            });
            expect(hostApi.widget.getDisplayableProperties("image")).toMatchObject({
                position: { x: 100, y: 48 },
                offset: { x: 0, y: 0 },
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it("does not commit held Displayable x layout when the animation is stopped", async () => {
        vi.useFakeTimers();
        try {
            const store = new WidgetRuntimeStateStore();
            const onWidgetPatch = vi.fn();
            const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope", onWidgetPatch });
            const animation = hostApi.widget.animateDisplayable("image", {
                id: "animation:x",
                target: { x: [0, 100] },
                transition: { type: "tween", durationMs: 1000, delayMs: 0, easing: "linear" },
                resetOnComplete: false,
                commitLayoutOnComplete: { x: 100 },
            });

            await vi.advanceTimersByTimeAsync(100);
            await hostApi.widget.stopDisplayableAnimation("animation:x");
            await expect(animation).resolves.toMatchObject({ id: "animation:x" });

            expect(store.getDisplayableMotion("scope\0image")).toBeNull();
            expect(onWidgetPatch).not.toHaveBeenCalled();
            expect(hostApi.widget.getDisplayableProperties("image").position.x).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("keeps persistent Displayable offsets when a Variant opacity transition runs", async () => {
        vi.useFakeTimers();
        try {
            const document = createDocument();
            const image = document.elements.image!;
            const appearance = (image.props as { appearance: AppearanceModel }).appearance;
            const defaultVariant = appearance.variants[0]!;
            const transparentVariant = {
                ...defaultVariant,
                id: "transparent",
                name: "Transparent",
                propertyGroups: defaultVariant.propertyGroups.map(group =>
                    group.key === "transformOpacity"
                        ? {
                              ...group,
                              rows: [{ conditions: null, value: 0 }],
                              transition: {
                                  type: "tween" as const,
                                  durationMs: 25,
                                  delayMs: 0,
                                  easing: "linear" as const,
                              },
                          }
                        : group,
                ),
            };
            appearance.variants = [...appearance.variants, transparentVariant];
            const store = new WidgetRuntimeStateStore();
            const hostApi = createHostApi({ document, widgetRuntimeStore: store, runtimeScopeId: "scope" });

            await hostApi.widget.setDisplayableProperties("image", { offsetX: 24, offsetY: -12 });
            expect(store.getDisplayableMotion("scope\0image")).toBeNull();

            const pending = hostApi.widget.setVariant("image", "transparent", { waitForTransition: true });

            // The variant opacity transition occupies the one-shot motion slot without
            // evicting the persistent offset (it used to replace the offset motion and
            // reset the widget to its un-offset origin on completion).
            expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
                target: { opacity: [1, 0] },
                resetOnComplete: true,
            });
            expect(store.getDisplayableBaseTransform("scope\0image")).toMatchObject({
                offsetX: 24,
                offsetY: -12,
            });
            expect(hostApi.widget.getDisplayableProperties("image").offset).toEqual({ x: 24, y: -12 });

            await vi.advanceTimersByTimeAsync(30);
            await pending;

            expect(hostApi.widget.getDisplayableProperties("image").offset).toEqual({ x: 24, y: -12 });
        } finally {
            vi.useRealTimers();
        }
    });

    it("folds held Displayable offset animations into the base transform on completion", async () => {
        vi.useFakeTimers();
        try {
            const store = new WidgetRuntimeStateStore();
            const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });
            const animation = hostApi.widget.animateDisplayable("image", {
                target: { x: [0, 100] },
                transition: { type: "tween", durationMs: 100, delayMs: 0, easing: "linear" },
                resetOnComplete: false,
            });

            await vi.advanceTimersByTimeAsync(16);
            expect(store.getDisplayableMotion("scope\0image")).toMatchObject({
                target: { x: [0, 100] },
            });

            await vi.advanceTimersByTimeAsync(100);
            await expect(animation).resolves.toMatchObject({
                target: { x: [0, 100] },
            });

            // Held offsets become the new persistent base and the motion slot is released,
            // so a later motion cannot evict the held pose and reads stay consistent.
            expect(store.getDisplayableMotion("scope\0image")).toBeNull();
            expect(store.getDisplayableBaseTransform("scope\0image")).toMatchObject({ offsetX: 100 });
            expect(hostApi.widget.getDisplayableProperties("image")).toMatchObject({
                position: { x: 0, y: 48 },
                offset: { x: 100, y: 0 },
            });
        } finally {
            vi.useRealTimers();
        }
    });

    it("resets to the persistent offset base when a held animation is stopped mid-flight", async () => {
        vi.useFakeTimers();
        try {
            const store = new WidgetRuntimeStateStore();
            const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });
            await hostApi.widget.setDisplayableProperties("image", { offsetX: 24 });
            const animation = hostApi.widget.animateDisplayable("image", {
                id: "animation:offset",
                target: { x: [24, 100] },
                transition: { type: "tween", durationMs: 1000, delayMs: 0, easing: "linear" },
                resetOnComplete: false,
            });

            await vi.advanceTimersByTimeAsync(100);
            await hostApi.widget.stopDisplayableAnimation("animation:offset");
            await expect(animation).resolves.toMatchObject({ id: "animation:offset" });

            // Stop = cancel: nothing is committed and reads report the pre-animation base pose.
            expect(store.getDisplayableMotion("scope\0image")).toBeNull();
            expect(store.getDisplayableBaseTransform("scope\0image")).toMatchObject({ offsetX: 24 });
            expect(hostApi.widget.getDisplayableProperties("image").offset).toEqual({ x: 24, y: 0 });
        } finally {
            vi.useRealTimers();
        }
    });

    it("stops Displayable animations by animation id and resolves pending waits", async () => {
        vi.useFakeTimers();
        try {
            const store = new WidgetRuntimeStateStore();
            const hostApi = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });
            let resolved = false;
            const animation = hostApi.widget.animateDisplayable("image", {
                id: "animation:test",
                target: { opacity: [0, 1] },
                transition: { type: "tween", durationMs: 1000, delayMs: 0, easing: "linear" },
                resetOnComplete: true,
            }).then(result => {
                resolved = true;
                return result;
            });

            await vi.advanceTimersByTimeAsync(100);
            expect(resolved).toBe(false);
            expect(store.getDisplayableMotion("scope\0image")).toMatchObject({ id: "animation:test" });

            await hostApi.widget.stopDisplayableAnimation("animation:test");

            await expect(animation).resolves.toMatchObject({ id: "animation:test" });
            expect(resolved).toBe(true);
            expect(store.getDisplayableMotion("scope\0image")).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it("wakes a wait started on another host API of the game when the animation is stopped", async () => {
        // A page's host API is rebuilt whenever the game's capabilities are, under any graph still
        // waiting on the old one - and a `Stop Animation` reaches the animation by id from any graph
        // of the game. When each host API kept its own waiters, the stop cleared the motion and woke
        // nobody: the waiting graph slept until the animation's full length had passed.
        vi.useFakeTimers();
        try {
            const store = new WidgetRuntimeStateStore();
            const waiting = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });
            const stopping = createHostApi({ widgetRuntimeStore: store, runtimeScopeId: "scope" });
            let resolved = false;
            const animation = waiting.widget.animateDisplayable("image", {
                id: "animation:rebuilt",
                target: { opacity: [0, 1] },
                transition: { type: "tween", durationMs: 1000, delayMs: 0, easing: "linear" },
                resetOnComplete: true,
            }).then(result => {
                resolved = true;
                return result;
            });

            await vi.advanceTimersByTimeAsync(100);
            await stopping.widget.stopDisplayableAnimation("animation:rebuilt");
            await vi.advanceTimersByTimeAsync(0);

            expect(resolved).toBe(true);
            await expect(animation).resolves.toMatchObject({ id: "animation:rebuilt" });
            expect(store.getDisplayableMotion("scope\0image")).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
});

/**
 * The sound family's transport half. `setVolume` doubles as the fade node, so its clamping and its
 * duration are the two things a bad slider binding would break.
 */
describe("createDevModeBlueprintHostApi sound transport", () => {
    it("clamps the volume and passes the fade through", async () => {
        const calls: unknown[] = [];
        const hostApi = createHostApi({
            onSetSoundVolume: (handle, volume, fadeMs) => void calls.push({ id: handle.id, volume, fadeMs }),
        });

        await hostApi.sound.setVolume({ kind: "soundHandle", id: "s1" }, 2, 800);
        await hostApi.sound.setVolume({ kind: "soundHandle", id: "s1" }, -1);

        // 2 from a slider bound to the wrong range means "as loud as it goes"; a dead control is the
        // worse answer, so this clamps rather than throws.
        expect(calls).toEqual([
            { id: "s1", volume: 1, fadeMs: 800 },
            { id: "s1", volume: 0, fadeMs: 0 },
        ]);
    });

    it("floors a negative seek at the start of the clip", async () => {
        const calls: unknown[] = [];
        const hostApi = createHostApi({ onSeekSound: (handle, timeMs) => void calls.push({ id: handle.id, timeMs }) });

        await hostApi.sound.seek({ kind: "soundHandle", id: "s1" }, -5);
        await hostApi.sound.seek({ kind: "soundHandle", id: "s1" }, 30_000);

        expect(calls).toEqual([{ id: "s1", timeMs: 0 }, { id: "s1", timeMs: 30_000 }]);
    });

    it("stays silent rather than throwing when the host backs no audio", async () => {
        const hostApi = createHostApi({});

        // The editor's surface preview. A graph built there has to run end to end.
        await expect(hostApi.sound.play({ assetId: "a1", audioTrackId: "bgm", loop: true, volume: 1 }))
            .resolves.toBeNull();
        await expect(hostApi.sound.setVolume({ kind: "soundHandle", id: "s1" }, 0.5)).resolves.toBeUndefined();
        await expect(hostApi.sound.seek({ kind: "soundHandle", id: "s1" }, 1000)).resolves.toBeUndefined();
    });

    it("hands the play request through untouched", async () => {
        const seen: BlueprintSoundPlayInput[] = [];
        const hostApi = createHostApi({
            onPlaySound: input => {
                seen.push(input);
                return { kind: "soundHandle", id: "s7" };
            },
        });

        const handle = await hostApi.sound.play({ assetId: "a1", audioTrackId: "bgm", loop: true, volume: 0.4 });

        expect(handle).toEqual({ kind: "soundHandle", id: "s7" });
        expect(seen[0]).toEqual({ assetId: "a1", audioTrackId: "bgm", loop: true, volume: 0.4 });
    });
});

/**
 * The character family reads global state rather than host callbacks, on purpose: the mirror is
 * written once per bundle and every host sharing the scope bridge - the app surfaces, each Game UI
 * slot surface, the workspace story preview - then answers identically without wiring anything.
 * These assert that contract, because a slot surface that silently answered `null` would look
 * exactly like a project with no characters.
 */
describe("createDevModeBlueprintHostApi character reads", () => {
    const ALICE = toBlueprintCharacterInfo({
        id: "char-alice",
        name: "Alice",
        color: "#40a8c4",
        avatarAssetId: "asset-alice",
    })!;

    it("answers getCharacter from the mirrored table", () => {
        const scope = new ScopeStoreBridge();
        scope.globalSet(BLUEPRINT_GAME_CHARACTERS_STATE_KEY, [ALICE]);
        const hostApi = createHostApi({ scope });

        expect(hostApi.game.getCharacter("char-alice")).toEqual({
            id: "char-alice",
            name: "Alice",
            color: { r: 64, g: 168, b: 196, a: 1 },
            avatar: { kind: "imageAsset", assetId: "asset-alice" },
        });
        // An id that is not in the table, and no id at all, are both "no character" - neither is an
        // error, because a graph authored against a since-deleted character must still run.
        expect(hostApi.game.getCharacter("char-gone")).toBeNull();
        expect(hostApi.game.getCharacter("")).toBeNull();
    });

    it("answers getCharacter with null before any mirror is written", () => {
        expect(createHostApi({}).game.getCharacter("char-alice")).toBeNull();
    });

    it("normalizes the speaker colour, defaulting to opaque white", () => {
        const scope = new ScopeStoreBridge();
        const hostApi = createHostApi({ scope });

        // Nothing mirrored yet: the pin is a non-nullable RGBAColor, so there is no "absent".
        expect(hostApi.game.getSpeakerColor()).toEqual({ r: 255, g: 255, b: 255, a: 1 });

        scope.globalSet(BLUEPRINT_GAME_SPEAKER_COLOR_STATE_KEY, { r: 64, g: 168, b: 196, a: 1 });
        expect(hostApi.game.getSpeakerColor()).toEqual({ r: 64, g: 168, b: 196, a: 1 });

        // A host that mirrored the raw profile hex instead of the parsed record still resolves.
        scope.globalSet(BLUEPRINT_GAME_SPEAKER_COLOR_STATE_KEY, "#40a8c4");
        expect(hostApi.game.getSpeakerColor()).toEqual({ r: 64, g: 168, b: 196, a: 1 });

        scope.globalSet(BLUEPRINT_GAME_SPEAKER_COLOR_STATE_KEY, null);
        expect(hostApi.game.getSpeakerColor()).toEqual({ r: 255, g: 255, b: 255, a: 1 });    });
});

/**
 * The mixer seam for host-owned media elements.
 *
 * `nl.video` renders a DOM `<video>`, which is on none of the engine's gain nodes - so the whole
 * product has to be computed here and written to `element.volume`. It used to be written the
 * authored volume unchanged, which meant muting the game left the clip blaring.
 *
 * With a bus tree that product is a **chain walk**, not one channel lookup: a clip on `bgm/quiet`
 * is attenuated by `quiet`, then by `bgm`, then by the player's BGM slider, then by master. Reading
 * a single channel - which is what this did when a track was a preset pinned to one of three fixed
 * channels - would leave every bus the author invented inaudible to the element.
 */
describe("createDevModeBlueprintHostApi element volume", () => {
    const TRACKS = [
        { id: "bgm", name: "Music", parentId: null, volume: 1, loop: true },
        { id: "sound", name: "SFX", parentId: null, volume: 1, loop: false },
        { id: "voice", name: "Voice", parentId: null, volume: 1, loop: false },
        { id: "quiet", name: "Quiet", parentId: "bgm", volume: 0.5, loop: false },
    ];

    function preferences(values: Partial<Record<string, number>>) {
        return (key: BlueprintGamePreferenceKey) => (values[key] ?? 1) as BlueprintGamePreferenceValue;
    }

    it("multiplies the authored volume by every bus in the chain, its slider and the master", () => {
        const hostApi = createHostApi({
            audioTracks: TRACKS,
            onGetGamePreference: preferences({ globalVolume: 0.5, bgmVolume: 0.4, soundVolume: 1 }),
        });

        // 0.8 authored * 0.5 `quiet` * 1 `bgm` * 0.4 BGM slider * 0.5 master
        expect(hostApi.sound.resolveElementVolume({ audioTrackId: "quiet", volume: 0.8 })).toBeCloseTo(0.08);
        // A different chain means a different slider governs it.
        expect(hostApi.sound.resolveElementVolume({ audioTrackId: "sound", volume: 1 })).toBeCloseTo(0.5);
    });

    it("reaches zero when the player mutes the game", () => {
        const hostApi = createHostApi({
            audioTracks: TRACKS,
            onGetGamePreference: preferences({ globalVolume: 0 }),
        });

        // The whole defect in one assertion: this used to be 1.
        expect(hostApi.sound.resolveElementVolume({ audioTrackId: "bgm", volume: 1 })).toBe(0);
    });

    it("governs a nested track by the seeded bus its chain runs through", () => {
        const hostApi = createHostApi({
            audioTracks: TRACKS,
            onGetGamePreference: preferences({ bgmVolume: 0.5, soundVolume: 1 }),
        });

        // `quiet` names no channel of its own; it is BGM because its chain passes through `bgm`.
        // 1 authored * 0.5 `quiet` * 0.5 BGM slider.
        expect(hostApi.sound.resolveElementVolume({ audioTrackId: "quiet", volume: 1 })).toBeCloseTo(0.25);
    });

    it("falls back to the SFX bus for an unset or dangling id", () => {
        const hostApi = createHostApi({
            audioTracks: TRACKS,
            onGetGamePreference: preferences({ soundVolume: 0.25, bgmVolume: 1 }),
        });

        expect(hostApi.sound.resolveElementVolume({ audioTrackId: null, volume: 1 })).toBeCloseTo(0.25);
        expect(hostApi.sound.resolveElementVolume({ audioTrackId: "deleted", volume: 1 })).toBeCloseTo(0.25);
    });

    it("plays at the authored level rather than silence when no game is running", () => {
        // `onGetGamePreference` is backed by `requireLiveGame`, which throws before the game boots.
        // A video on a title screen must still be audible.
        const hostApi = createHostApi({
            audioTracks: TRACKS,
            onGetGamePreference: () => {
                throw new Error("game runtime is not available");
            },
        });

        expect(hostApi.sound.resolveElementVolume({ audioTrackId: "bgm", volume: 0.6 })).toBeCloseTo(0.6);
    });

    it("hands mixer subscribers to the host and returns a no-op disposer without one", () => {
        const listeners: Array<() => void> = [];
        const hostApi = createHostApi({
            onSubscribeGamePreferences: listener => {
                listeners.push(listener);
                return () => void listeners.splice(listeners.indexOf(listener), 1);
            },
        });

        const dispose = hostApi.sound.subscribeMixerChanges(() => undefined);
        expect(listeners).toHaveLength(1);
        dispose();
        expect(listeners).toHaveLength(0);

        // A host with no preference stream (the editor preview) must not make this throw.
        expect(() => createHostApi({}).sound.subscribeMixerChanges(() => undefined)()).not.toThrow();    });

    /**
     * The per-bus volume seam, which is what `Get/Set Track Volume` runs on.
     *
     * Distinct from `sound.setVolume` above: that one addresses a playing clip by handle and dies
     * with it, this one moves a fader that applies to everything under the bus and is persisted.
     */
    it("forwards track volume to the host and clamps the write", async () => {
        const writes: Array<[string, number]> = [];
        const hostApi = createHostApi({
            onGetTrackVolume: trackId => (trackId === "alice" ? 0.3 : 1),
            onSetTrackVolume: (trackId, volume) => void writes.push([trackId, volume]),
        });

        expect(hostApi.sound.getTrackVolume("alice")).toBeCloseTo(0.3);
        await hostApi.sound.setTrackVolume("alice", 1.4);
        await hostApi.sound.setTrackVolume("alice", -2);
        await hostApi.sound.setTrackVolume("alice", Number.NaN);
        expect(writes).toEqual([["alice", 1], ["alice", 0], ["alice", 1]]);
    });

    it("reads unity and swallows the write when the host backs no mixer", async () => {
        // The editor preview. Unity rather than zero, so a slider bound on the canvas sits at the
        // top instead of reading to the author as a muted bus.
        const hostApi = createHostApi({});

        expect(hostApi.sound.getTrackVolume("alice")).toBe(1);
        await expect(hostApi.sound.setTrackVolume("alice", 0.5)).resolves.toBeUndefined();
    });
});

describe("createDevModeBlueprintHostApi language", () => {
    const localizationConfig = {
        sourceLocale: "en",
        locales: [{ code: "en" }, { code: "ja" }],
    } as unknown as CreateBlueprintHostApiRuntimeOptions["localizationConfig"];

    function createLanguageHostApi(onLocaleChanged?: (code: string) => Promise<void> | void) {
        const scope = new ScopeStoreBridge();
        const hostApi = createDevModeBlueprintHostApi({
            document: createDocument(),
            scope,
            activeSurfaceId: "page",
            emit: () => undefined,
            onOpenSurface: () => undefined,
            onPageBack: () => undefined,
            onWidgetPatch: () => undefined,
            widgetRuntimeStore: new WidgetRuntimeStateStore(),
            localizationConfig,
            onLocaleChanged,
        });
        return { hostApi, scope };
    }

    it("hands the whole change to the host, store included", async () => {
        // The host owns the write because one of the answers a project can give is "not this
        // session": a language kept for the next launch must not reach the key this session reads.
        // So the bridge must not have written one before the host is asked.
        const seen: Array<string | undefined> = [];
        const { hostApi, scope } = createLanguageHostApi(code => {
            seen.push(code);
            seen.push(scope.persistenceGet(LOCALE_STORAGE_KEY) as string | undefined);
        });

        await hostApi.localization.setLocale("ja");

        expect(seen).toEqual(["ja", undefined]);
        // And the bridge does not write one afterwards either - the host is the only writer.
        expect(scope.persistenceGet(LOCALE_STORAGE_KEY)).toBeUndefined();
    });

    it("waits for the host before the node moves on", async () => {
        // Set Language must not return while the host is still writing the save it is about to
        // restart out of - the next node would run in a game that is already going away.
        let settled = false;
        const { hostApi } = createLanguageHostApi(async () => {
            await Promise.resolve();
            settled = true;
        });

        await hostApi.localization.setLocale("ja");

        expect(settled).toBe(true);
    });

    it("stores the language itself on a host that wants no say in it", async () => {
        // The editor preview, and every host that has no game a language could be inconsistent with.
        const { hostApi } = createLanguageHostApi();

        await expect(hostApi.localization.setLocale("ja")).resolves.toBeUndefined();
        expect(await hostApi.localization.getLocale()).toBe("ja");
    });

    /**
     * The language matched from the player's system at boot is written session-only, so it lives in
     * the scope's map and in no store. A read that went to the store would answer with the source
     * language while the game is visibly being read in another one - and, because a store read
     * writes its answer back, would evict the seeded value on the way past.
     */
    it("answers with a session-only language rather than going to the store", async () => {
        const { hostApi, scope } = createLanguageHostApi();
        const adapter = {
            getAll: async () => ({}),
            getValue: vi.fn(async () => undefined),
            setValue: async () => undefined,
        };
        scope.setPersistenceAdapter(adapter);
        // The adapter hydrates the map asynchronously and replaces it wholesale; seed after that
        // has landed, which is also the order a boot runs in.
        await scope.reloadPersistenceSnapshot();
        scope.persistenceSetSessionOnly(LOCALE_STORAGE_KEY, "ja");

        expect(await hostApi.localization.getLocale()).toBe("ja");
        expect(adapter.getValue).not.toHaveBeenCalled();
        expect(scope.persistenceGet(LOCALE_STORAGE_KEY)).toBe("ja");
    });

    it("falls back to the store, then to the source language", async () => {
        const { hostApi, scope } = createLanguageHostApi();
        scope.setPersistenceAdapter({ getAll: async () => ({}), getValue: async () => "ja", setValue: async () => undefined });
        expect(await hostApi.localization.getLocale()).toBe("ja");

        const bare = createLanguageHostApi();
        bare.scope.setPersistenceAdapter({
            getAll: async () => ({}),
            getValue: async () => undefined,
            setValue: async () => undefined,
        });
        expect(await bare.hostApi.localization.getLocale()).toBe("en");
    });
});

/**
 * Every preference an author can set a default for is one a graph can read and write.
 *
 * The bridge checks writes against a list of its own, and that list is a `Set` literal of a union
 * type - which does not have to be exhaustive, so a key added to the union and forgotten there
 * compiles cleanly and then throws at runtime. The author sees a `Set ...` node that runs and
 * changes nothing, which is how `textRevealDuration` shipped broken for exactly as long as it took
 * to try it in a game.
 */
describe("game preference keys", () => {
    const sampleFor = (key: string): BlueprintGamePreferenceValue => {
        const spec = (PLAYER_PREFERENCE_SPECS as Record<string, { kind: string, defaultValue: unknown }>)[key];
        if (!spec) {
            // Runtime-only, and there is one: `skipping` is a boolean the host owns.
            return true;
        }
        return spec.defaultValue as BlueprintGamePreferenceValue;
    };

    it("accepts every key the project can configure", async () => {
        const writes: Array<{ key: string, value: BlueprintGamePreferenceValue }> = [];
        const hostApi = createHostApi({
            onGetGamePreference: key => sampleFor(key),
            onSetGamePreference: (key, value) => {
                writes.push({ key, value });
            },
        });
        const keys = [...PLAYER_PREFERENCE_KEYS, ...RUNTIME_PREFERENCE_KEYS];

        for (const key of keys) {
            expect(() => hostApi.game.getPreference(key as BlueprintGamePreferenceKey)).not.toThrow();
            await hostApi.game.setPreference(key as BlueprintGamePreferenceKey, sampleFor(key));
        }

        expect(writes.map(write => write.key)).toEqual(keys);
    });

    it("lets the text fade be turned off, which is what zero is for", async () => {
        const writes: Array<{ key: string, value: BlueprintGamePreferenceValue }> = [];
        const hostApi = createHostApi({
            onGetGamePreference: () => 0,
            onSetGamePreference: (key, value) => {
                writes.push({ key, value });
            },
        });

        await hostApi.game.setPreference("textRevealDuration", 0);
        await hostApi.game.setPreference("textRevealDuration", 400);
        await expect(hostApi.game.setPreference("textRevealDuration", -1)).rejects.toThrow(/textRevealDuration/);

        expect(writes).toEqual([
            { key: "textRevealDuration", value: 0 },
            { key: "textRevealDuration", value: 400 },
        ]);
    });
});
