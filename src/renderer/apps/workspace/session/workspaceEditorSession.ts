import { FileCode2, FileText, Image, Music, PanelsTopLeft, User } from "lucide-react";
import { createElement, type ReactNode } from "react";
import type { EditorGroup, EditorLayout, EditorTabDefinition } from "@/apps/workspace/registry/types";
import { createWelcomeTab } from "@/apps/workspace/modules/welcome/openWelcomeTab";
import { createHelpTab, HELP_TAB_ID } from "@/apps/workspace/modules/help/openHelpTab";
import { isHelpTopicId } from "@/lib/help";
import { BlueprintEntryTab } from "@/apps/workspace/modules/blueprint-lite/editors/BlueprintEntryTab";
import { blueprintEntryTabIcon } from "@/apps/workspace/modules/blueprint-lite/openBlueprintEditorTab";
import {
    getBlueprintEntryTabId,
    type BlueprintEntryOwnerKind,
    type BlueprintEntryTabPayload,
} from "@/apps/workspace/modules/blueprint-lite/blueprintEntryTabId";
import { UISurfaceEditorTab } from "@/apps/workspace/modules/ui-editor/editors/UISurfaceEditorTab";
import { CharacterEditor } from "@/apps/workspace/modules/characters/editors/CharacterEditor";
import { ImagePreviewEditor } from "@/apps/workspace/modules/assets/editors/ImagePreviewEditor";
import { AudioPreviewEditor } from "@/apps/workspace/modules/assets/editors/AudioPreviewEditor";
import { TextEditor } from "@/apps/workspace/modules/assets/editors/text/TextEditor";
import { isTextEditableAsset } from "@/apps/workspace/modules/assets/editors/text/textEditableFiles";
// The id prefix lives apart from the component so `trySerializeTab` can recognise a text tab
// without the session module depending on Monaco to do it.
import { TEXT_EDITOR_TAB_PREFIX, getTextEditorTabId } from "@/apps/workspace/modules/assets/editors/text/textEditorTabId";
import { ScriptPreviewEditor } from "@/apps/workspace/modules/blueprint-lite/ts/ScriptPreviewEditor";
import { SCRIPT_PREVIEW_TAB_PREFIX, getScriptPreviewTabId } from "@/apps/workspace/modules/blueprint-lite/ts/scriptPreviewTabId";
import { isScriptSourcePath } from "@shared/project/scriptsDirectory";
import { StorySceneEditorTab } from "@/apps/workspace/modules/story/scene-editor/StorySceneEditorTab";
import {
    getStorySceneEditorTabId,
    withoutDraftJump,
    type StorySceneEditorTabPayload,
} from "@/apps/workspace/modules/story/scene-editor/storySceneEditorTabId";
import { createStoryMotionEditorTab } from "@/apps/workspace/modules/story-motion/StoryMotionEditorTab";
import type { StoryMotionEditorPayload } from "@/apps/workspace/modules/story-motion/storyMotionTypes";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import type { Asset } from "@/lib/workspace/services/assets/types";
import { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import { CharacterService } from "@/lib/workspace/services/core/CharacterService";
import { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { EDITOR_SPLIT_RATIO_EPSILON } from "@/lib/workspace/services/ui/UIStore";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import { FocusArea } from "@/lib/workspace/services/ui/types";
import { StoryService } from "@/lib/workspace/services/story/StoryService";
import { stableProjectKeyToken } from "@shared/utils/stableKeyHash";
import { createDashboardTab } from "@/apps/workspace/modules/dashboard/openDashboardTab";
import { DASHBOARD_TAB_ID } from "@/apps/workspace/modules/dashboard/dashboardTabId";
import { createBlueprintWallTab } from "@/apps/workspace/modules/blueprint-wall/openBlueprintWallTab";
import { BLUEPRINT_WALL_TAB_ID } from "@/apps/workspace/modules/blueprint-wall/blueprintWallTabId";
import { createPageOverviewTab } from "@/apps/workspace/modules/page-overview/openPageOverviewTab";
import { PAGE_OVERVIEW_TAB_ID, readPageOverviewPayload, type PageOverviewTabPayload } from "@/apps/workspace/modules/page-overview/pageOverviewTabId";

/** Legacy global settings key; stored in Electron userData/state/global.json. */
export const WORKSPACE_EDITOR_SESSION_SETTINGS_KEY = "ui.editor.session";
const WORKSPACE_EDITOR_SESSION_SETTINGS_KEY_PREFIX = `${WORKSPACE_EDITOR_SESSION_SETTINGS_KEY}.project`;

const WELCOME_TAB_ID = "narraleaf-studio:welcome";
const SURFACE_TAB_PREFIX = "ui-editor:surface:";
const CHARACTER_TAB_PREFIX = "narraleaf-studio:character-editor-";
const IMAGE_PREVIEW_PREFIX = "narraleaf-studio:assets:image-preview-";
const AUDIO_PREVIEW_PREFIX = "narraleaf-studio:assets:audio-preview-";
const STORY_SCENE_TAB_PREFIX = "story:scene:";
const STORY_MOTION_TAB_PREFIX = "story-motion:";
/**
 * Owner kinds accepted when reading a blueprint tab back off disk.
 *
 * Keyed off the union instead of listed loose, because this set already drifted once and did so
 * silently: `storyAction` was added to `BlueprintEntryOwnerKind` but never added here, so every
 * story-action blueprint tab failed `isBlueprintEntryPayload` and was dropped by `trySerializeTab`
 * - the tab never even reached the session file, and came back missing after every restart.
 * The `satisfies` makes the next added owner kind a compile error until it is decided here.
 */
const BLUEPRINT_ENTRY_OWNER_KINDS = new Set<string>(
    Object.keys({
        globalMain: true,
        surfaceMain: true,
        widgetMain: true,
        widgetValue: true,
        componentWidgetMain: true,
        storyAction: true,
    } satisfies Record<BlueprintEntryOwnerKind, true>),
);

/**
 * What a tab is, minus how it was opened. The `preview` flag below rides on top of every one of
 * these, so a session comes back with the same provisional tab it was left with rather than
 * quietly turning it into one more tab to close.
 */
export type SerializedTabContent =
    | { kind: "welcome" }
    | { kind: "help"; topicId?: string }
    | { kind: "dashboard" }
    | { kind: "blueprintOverview" }
    | { kind: "pageOverview"; payload: PageOverviewTabPayload }
    | { kind: "surface"; surfaceId: string }
    | { kind: "blueprint"; title: string; payload: BlueprintEntryTabPayload }
    | { kind: "character"; characterId: string }
    | { kind: "assetImage"; assetId: string; title: string }
    | { kind: "assetAudio"; assetId: string; title: string }
    | { kind: "assetText"; assetId: string; title: string }
    /** A read-only look at one of the project's scripts. The ref is the whole of what it needs. */
    | { kind: "blueprintScript"; scriptRef: string; title: string }
    | { kind: "storyScene"; title: string; payload: StorySceneEditorTabPayload }
    | { kind: "storyMotion"; title: string; payload: StoryMotionEditorPayload };

export type SerializedTab = SerializedTabContent & {
    /** The tab was the pane's preview - see `EditorTabDefinition.preview`. */
    preview?: boolean;
};

/** Legacy single-group session. Still read (and upgraded) so existing installs keep their tabs. */
export type WorkspaceEditorSessionV1 = {
    version: 1;
    groupId: string;
    focus: string | null;
    tabs: SerializedTab[];
};

/**
 * A node of the persisted split tree. Mirrors EditorLayout, but tabs are stored in their
 * serializable form and `focus` is a tab *id* - ids are derived from the resource the tab points
 * at, so they survive a restart while indices would not survive a tab failing to deserialize.
 */
export type SerializedEditorNode =
    | { kind: "group"; id: string; focus: string | null; tabs: SerializedTab[] }
    | {
          kind: "split";
          id: string;
          direction: "horizontal" | "vertical";
          ratio: number;
          first: SerializedEditorNode;
          second: SerializedEditorNode;
      };

export type WorkspaceEditorSessionV2 = {
    version: 2;
    layout: SerializedEditorNode;
    /** Group that owned editor focus, so the caret lands back in the pane the user left it in. */
    activeGroupId: string | null;
};

/** What callers work with: parsing always normalises a stored v1 up to this shape. */
export type WorkspaceEditorSession = WorkspaceEditorSessionV2;

export type WorkspaceEditorSessionProjectRef = {
    projectPath: string;
    projectIdentifier?: string | null;
};

export function getWorkspaceEditorSessionSettingsKey(projectRef: WorkspaceEditorSessionProjectRef): string {
    return `${WORKSPACE_EDITOR_SESSION_SETTINGS_KEY_PREFIX}.${stableProjectKeyToken(projectRef)}`;
}

function isBlueprintEntryPayload(value: unknown): value is BlueprintEntryTabPayload {
    if (!value || typeof value !== "object") {
        return false;
    }
    const o = value as Record<string, unknown>;
    if (typeof o.blueprintId !== "string") {
        return false;
    }
    // `surfaceId` is optional *by design* (see BlueprintEntryTabPayload): a story-action blueprint
    // hangs off a story action, not off a surface, so it has none to record. Demanding a string
    // here made those tabs unserializable, which is why they disappeared instead of coming back.
    if (o.surfaceId !== undefined && typeof o.surfaceId !== "string") {
        return false;
    }
    if (typeof o.ownerKind !== "string" || !BLUEPRINT_ENTRY_OWNER_KINDS.has(o.ownerKind)) {
        return false;
    }
    if (o.componentId !== undefined && typeof o.componentId !== "string") {
        return false;
    }
    if (o.elementId !== undefined && typeof o.elementId !== "string") {
        return false;
    }
    if (o.propPath !== undefined && typeof o.propPath !== "string") {
        return false;
    }
    if (o.focusEventId !== undefined && typeof o.focusEventId !== "string") {
        return false;
    }
    if (o.focusFunctionId !== undefined && typeof o.focusFunctionId !== "string") {
        return false;
    }
    if (o.focusFieldId !== undefined && typeof o.focusFieldId !== "string") {
        return false;
    }
    if (o.focusNodeId !== undefined && typeof o.focusNodeId !== "string") {
        return false;
    }
    return true;
}

function isStorySceneEditorPayload(value: unknown): value is StorySceneEditorTabPayload {
    if (!value || typeof value !== "object") {
        return false;
    }
    const o = value as Record<string, unknown>;
    return typeof o.storyId === "string" && o.storyId.length > 0 && typeof o.sceneId === "string" && o.sceneId.length > 0;
}

function isStoryMotionEditorPayload(value: unknown): value is StoryMotionEditorPayload {
    if (!value || typeof value !== "object") {
        return false;
    }
    const o = value as Record<string, unknown>;
    if (typeof o.animationId !== "string" || o.animationId.length === 0) {
        return false;
    }
    if (o.actionContext === undefined) {
        return true;
    }
    if (!o.actionContext || typeof o.actionContext !== "object") {
        return false;
    }
    const actionContext = o.actionContext as Record<string, unknown>;
    if (
        typeof actionContext.storyId !== "string" ||
        actionContext.storyId.length === 0 ||
        typeof actionContext.sceneId !== "string" ||
        actionContext.sceneId.length === 0 ||
        typeof actionContext.blockId !== "string" ||
        actionContext.blockId.length === 0
    ) {
        return false;
    }
    if (actionContext.storyName !== undefined && typeof actionContext.storyName !== "string") {
        return false;
    }
    if (actionContext.sceneName !== undefined && typeof actionContext.sceneName !== "string") {
        return false;
    }
    return true;
}

/**
 * If a tab has no supported serialization strategy, returns null (tab is dropped from session).
 */
export function trySerializeTab(tab: EditorTabDefinition): SerializedTab | null {
    const content = serializeTabContent(tab);
    if (!content) {
        return null;
    }
    return tab.preview ? { ...content, preview: true } : content;
}

/** The half of {@link trySerializeTab} that decides what kind of tab this is. */
function serializeTabContent(tab: EditorTabDefinition): SerializedTabContent | null {
    if (tab.id === WELCOME_TAB_ID) {
        return { kind: "welcome" };
    }
    if (tab.id === HELP_TAB_ID) {
        // The topic travels so a restart reopens what was being read, not the top of the list.
        const topicId = (tab.payload as { topicId?: unknown } | undefined)?.topicId;
        return { kind: "help", topicId: typeof topicId === "string" ? topicId : undefined };
    }
    if (tab.id === DASHBOARD_TAB_ID) {
        return { kind: "dashboard" };
    }
    if (tab.id === BLUEPRINT_WALL_TAB_ID) {
        return { kind: "blueprintOverview" };
    }
    if (tab.id === PAGE_OVERVIEW_TAB_ID) {
        // The page travels, so a restart reopens the overview where it was left.
        return { kind: "pageOverview", payload: readPageOverviewPayload(tab.payload) };
    }
    if (tab.id.startsWith(SURFACE_TAB_PREFIX)) {
        const surfaceId = tab.id.slice(SURFACE_TAB_PREFIX.length);
        if (!surfaceId) {
            return null;
        }
        return { kind: "surface", surfaceId };
    }
    if (isBlueprintEntryPayload(tab.payload)) {
        return { kind: "blueprint", title: tab.title, payload: tab.payload };
    }
    if (tab.id.startsWith(CHARACTER_TAB_PREFIX)) {
        const characterId = tab.id.slice(CHARACTER_TAB_PREFIX.length);
        if (!characterId) {
            return null;
        }
        return { kind: "character", characterId };
    }
    if (tab.id.startsWith(IMAGE_PREVIEW_PREFIX)) {
        const assetId = tab.id.slice(IMAGE_PREVIEW_PREFIX.length);
        if (!assetId) {
            return null;
        }
        return { kind: "assetImage", assetId, title: tab.title };
    }
    if (tab.id.startsWith(AUDIO_PREVIEW_PREFIX)) {
        const assetId = tab.id.slice(AUDIO_PREVIEW_PREFIX.length);
        if (!assetId) {
            return null;
        }
        return { kind: "assetAudio", assetId, title: tab.title };
    }
    if (tab.id.startsWith(TEXT_EDITOR_TAB_PREFIX)) {
        const assetId = tab.id.slice(TEXT_EDITOR_TAB_PREFIX.length);
        if (!assetId) {
            return null;
        }
        return { kind: "assetText", assetId, title: tab.title };
    }
    if (tab.id.startsWith(SCRIPT_PREVIEW_TAB_PREFIX)) {
        const scriptRef = tab.id.slice(SCRIPT_PREVIEW_TAB_PREFIX.length);
        if (!scriptRef) {
            return null;
        }
        return { kind: "blueprintScript", scriptRef, title: tab.title };
    }
    if (tab.id.startsWith(STORY_SCENE_TAB_PREFIX) && isStorySceneEditorPayload(tab.payload)) {
        return { kind: "storyScene", title: tab.title, payload: withoutDraftJump(tab.payload) };
    }
    if (tab.id.startsWith(STORY_MOTION_TAB_PREFIX) && isStoryMotionEditorPayload(tab.payload)) {
        return { kind: "storyMotion", title: tab.title, payload: tab.payload };
    }
    return null;
}

function serializeGroup(group: EditorGroup): SerializedEditorNode {
    const tabs: SerializedTab[] = [];
    const keptTabIds: string[] = [];
    for (const tab of group.tabs) {
        const s = trySerializeTab(tab);
        if (s) {
            tabs.push(s);
            keptTabIds.push(tab.id);
        }
    }
    let focus = group.focus;
    if (focus !== null && !keptTabIds.includes(focus)) {
        focus = keptTabIds.length > 0 ? keptTabIds[keptTabIds.length - 1] : null;
    }
    return { kind: "group", id: group.id, focus, tabs };
}

function serializeNode(layout: EditorLayout): SerializedEditorNode {
    if ("tabs" in layout) {
        return serializeGroup(layout);
    }
    return {
        kind: "split",
        id: layout.id,
        direction: layout.direction,
        ratio: layout.ratio,
        first: serializeNode(layout.first),
        second: serializeNode(layout.second),
    };
}

/**
 * Build a persistable session from the current editor layout, splits and ratios included.
 *
 * An empty layout serializes to an empty session rather than to nothing: closing every tab is a
 * state the user chose, and it has to overwrite the stored session or the tabs come back on the
 * next launch.
 */
export function serializeEditorSession(
    layout: EditorLayout,
    activeGroupId: string | null = null,
): WorkspaceEditorSessionV2 {
    return { version: 2, layout: serializeNode(layout), activeGroupId };
}

function isSerializedTab(value: unknown): value is SerializedTab {
    if (!value || typeof value !== "object") {
        return false;
    }
    const o = value as Record<string, unknown>;
    const kind = o.kind;
    if (kind === "welcome" || kind === "dashboard" || kind === "blueprintOverview") {
        return true;
    }
    if (kind === "pageOverview") {
        return true;
    }
    if (kind === "surface" && typeof o.surfaceId === "string" && o.surfaceId.length > 0) {
        return true;
    }
    if (kind === "blueprint" && typeof o.title === "string" && isBlueprintEntryPayload(o.payload)) {
        return true;
    }
    if (kind === "character" && typeof o.characterId === "string" && o.characterId.length > 0) {
        return true;
    }
    if (
        kind === "assetImage" &&
        typeof o.assetId === "string" &&
        o.assetId.length > 0 &&
        typeof o.title === "string"
    ) {
        return true;
    }
    if (
        kind === "assetAudio" &&
        typeof o.assetId === "string" &&
        o.assetId.length > 0 &&
        typeof o.title === "string"
    ) {
        return true;
    }
    if (
        kind === "assetText" &&
        typeof o.assetId === "string" &&
        o.assetId.length > 0 &&
        typeof o.title === "string"
    ) {
        return true;
    }
    if (
        kind === "blueprintScript" &&
        typeof o.scriptRef === "string" &&
        // The same predicate the host applies before it opens anything: a hand-edited session file
        // must not be able to name a path outside `scripts/`.
        isScriptSourcePath(o.scriptRef) &&
        typeof o.title === "string"
    ) {
        return true;
    }
    if (kind === "storyScene" && typeof o.title === "string" && isStorySceneEditorPayload(o.payload)) {
        return true;
    }
    if (kind === "storyMotion" && typeof o.title === "string" && isStoryMotionEditorPayload(o.payload)) {
        return true;
    }
    return false;
}

function parseSerializedNode(raw: unknown, depth: number = 0): SerializedEditorNode | null {
    // Depth cap: the tree comes off disk, and a hand-edited or corrupted file must not be able to
    // blow the stack before the shape checks below get a chance to reject it.
    if (!raw || typeof raw !== "object" || depth > 32) {
        return null;
    }
    const o = raw as Record<string, unknown>;

    if (o.kind === "group") {
        if (typeof o.id !== "string" || !o.id) {
            return null;
        }
        if (o.focus !== null && typeof o.focus !== "string") {
            return null;
        }
        if (!Array.isArray(o.tabs)) {
            return null;
        }
        const tabs: SerializedTab[] = [];
        for (const item of o.tabs) {
            if (isSerializedTab(item)) {
                tabs.push(item);
            }
        }
        return { kind: "group", id: o.id, focus: o.focus === null ? null : (o.focus as string), tabs };
    }

    if (o.kind === "split") {
        if (typeof o.id !== "string" || !o.id) {
            return null;
        }
        if (o.direction !== "horizontal" && o.direction !== "vertical") {
            return null;
        }
        if (typeof o.ratio !== "number" || !Number.isFinite(o.ratio)) {
            return null;
        }
        const first = parseSerializedNode(o.first, depth + 1);
        const second = parseSerializedNode(o.second, depth + 1);
        if (!first || !second) {
            return null;
        }
        return {
            kind: "split",
            id: o.id,
            direction: o.direction,
            ratio: Math.min(1 - EDITOR_SPLIT_RATIO_EPSILON, Math.max(EDITOR_SPLIT_RATIO_EPSILON, o.ratio)),
            first,
            second,
        };
    }

    return null;
}

/**
 * Parse and validate stored JSON, upgrading a v1 session to the v2 shape so callers only ever see
 * one form. Returns null if invalid or an unsupported version.
 */
export function parseWorkspaceEditorSession(raw: unknown): WorkspaceEditorSessionV2 | null {
    if (!raw || typeof raw !== "object") {
        return null;
    }
    const o = raw as Record<string, unknown>;

    if (o.version === 1) {
        if (typeof o.groupId !== "string" || !o.groupId) {
            return null;
        }
        if (o.focus !== null && typeof o.focus !== "string") {
            return null;
        }
        if (!Array.isArray(o.tabs)) {
            return null;
        }
        const tabs: SerializedTab[] = [];
        for (const item of o.tabs) {
            if (isSerializedTab(item)) {
                tabs.push(item);
            }
        }
        return {
            version: 2,
            layout: { kind: "group", id: o.groupId, focus: o.focus === null ? null : o.focus, tabs },
            activeGroupId: o.groupId,
        };
    }

    if (o.version === 2) {
        const layout = parseSerializedNode(o.layout);
        if (!layout) {
            return null;
        }
        return {
            version: 2,
            layout,
            activeGroupId: typeof o.activeGroupId === "string" ? o.activeGroupId : null,
        };
    }

    return null;
}

/** Every serializable tab in the tree, for callers that only care about the count. */
export function countSessionTabs(node: SerializedEditorNode): number {
    return node.kind === "group"
        ? node.tabs.length
        : countSessionTabs(node.first) + countSessionTabs(node.second);
}

function surfaceIcon(): ReactNode {
    return createElement(PanelsTopLeft, { className: "w-4 h-4" });
}

function userIcon(): ReactNode {
    return createElement(User, { className: "w-4 h-4" });
}

function imageIcon(): ReactNode {
    return createElement(Image, { className: "w-4 h-4" });
}

function audioIcon(): ReactNode {
    return createElement(Music, { className: "w-4 h-4" });
}

function storyIcon(): ReactNode {
    return createElement(FileText, { className: "w-4 h-4" });
}

/** Same glyph the open path gives a text tab, so a restored tab is indistinguishable. */
function textIcon(): ReactNode {
    return createElement(FileText, { className: "w-4 h-4" });
}

/** Same glyph the blueprints section gives a script preview, for the same reason. */
function scriptIcon(): ReactNode {
    return createElement(FileCode2, { className: "w-4 h-4" });
}

/**
 * Rebuild a live tab definition from its serialized form. Null when the tab's
 * resource no longer exists (deleted scene/asset/…) - callers drop the entry.
 * Exported for the closed-tab reopen path, which shares this rebuild logic.
 */
export function buildTabDefinition(ctx: WorkspaceContext, entry: SerializedTab): EditorTabDefinition | null {
    const tab = buildTabDefinitionContent(ctx, entry);
    if (!tab) {
        return null;
    }
    return entry.preview ? { ...tab, preview: true } : tab;
}

/** The half of {@link buildTabDefinition} that rebuilds the editor behind the tab. */
function buildTabDefinitionContent(ctx: WorkspaceContext, entry: SerializedTab): EditorTabDefinition | null {
    if (entry.kind === "welcome") {
        return createWelcomeTab();
    }
    if (entry.kind === "help") {
        // A topic that no longer exists reopens the browser at its first topic rather than
        // dropping the tab: the reader is still valid, only the bookmark is gone.
        return createHelpTab(entry.topicId && isHelpTopicId(entry.topicId) ? entry.topicId : undefined);
    }
    if (entry.kind === "dashboard") {
        return createDashboardTab();
    }
    if (entry.kind === "blueprintOverview") {
        return createBlueprintWallTab();
    }
    if (entry.kind === "pageOverview") {
        // A page deleted since is dropped by the overview itself, which falls back to the first page.
        return createPageOverviewTab(readPageOverviewPayload(entry.payload));
    }
    if (entry.kind === "surface") {
        const documentService = ctx.services.get<UIDocumentService>(Services.UIDocument);
        const doc = documentService.getDocument();
        const surface = doc.surfaces.find(s => s.id === entry.surfaceId);
        if (!surface) {
            return null;
        }
        const tabId = `${SURFACE_TAB_PREFIX}${entry.surfaceId}`;
        return {
            id: tabId,
            title: surface.name,
            icon: surfaceIcon(),
            component: UISurfaceEditorTab,
            payload: { surfaceId: entry.surfaceId },
            closable: true,
        };
    }
    if (entry.kind === "blueprint") {
        const p = entry.payload;
        const documentService = ctx.services.get<UIDocumentService>(Services.UIDocument);
        const localBlueprintService = ctx.services.get<LocalBlueprintService>(Services.LocalBlueprint);
        const document = documentService.getDocument();
        const blueprintDocument = localBlueprintService.getBlueprintDocument();
        if (!blueprintDocument.blueprints[p.blueprintId]) {
            return null;
        }
        // Only three owner kinds put a real UISurfaceId in `surfaceId`, so only those three can be
        // checked against the document - same gating the widget/component checks below already do.
        // For the rest, `surfaceId` is not a surface reference at all:
        //   globalMain           -> the GLOBAL_MAIN_OWNER_KEY sentinel ("globalMain")
        //   componentWidgetMain  -> a `component-editor:<componentId>` pseudo id (the component is
        //                           what gets checked, in the branch below)
        //   storyAction          -> absent entirely; the blueprint hangs off a story action
        // For those, "no surface with this id" is their permanent, correct state rather than a
        // deleted resource - reading it as a dead reference is what silently ate their tabs.
        if (
            (p.ownerKind === "surfaceMain" || p.ownerKind === "widgetMain" || p.ownerKind === "widgetValue") &&
            !document.surfaces.some(surface => surface.id === p.surfaceId)
        ) {
            return null;
        }
        if (p.ownerKind === "componentWidgetMain") {
            const component = p.componentId
                ? document.components?.find(item => item.id === p.componentId)
                : undefined;
            if (!component || !p.elementId || !component.elements[p.elementId]) {
                return null;
            }
        } else if (p.ownerKind === "widgetMain" || p.ownerKind === "widgetValue") {
            if (!p.elementId || !document.elements[p.elementId]) {
                return null;
            }
            if (p.ownerKind === "widgetValue" && !p.propPath) {
                return null;
            }
        }
        const tabId = getBlueprintEntryTabId({
            blueprintId: p.blueprintId,
            surfaceId: p.surfaceId,
            elementId: p.elementId,
            propPath: p.propPath,
        });
        return {
            id: tabId,
            title: entry.title,
            icon: blueprintEntryTabIcon(),
            component: BlueprintEntryTab,
            payload: p,
            closable: true,
        };
    }
    if (entry.kind === "character") {
        const characterService = ctx.services.get<CharacterService>(Services.Character);
        const character = characterService.getCharacter(entry.characterId);
        if (!character) {
            return null;
        }
        const profile = character.profile.getProfile();
        return {
            id: `${CHARACTER_TAB_PREFIX}${entry.characterId}`,
            title: profile.name,
            icon: userIcon(),
            component: CharacterEditor,
            closable: true,
            payload: { character },
        };
    }
    if (entry.kind === "assetImage") {
        const assetsService = ctx.services.get<AssetsService>(Services.Assets);
        const asset = assetsService.getAssets()[AssetType.Image][entry.assetId] as Asset<AssetType.Image> | undefined;
        if (!asset) {
            return null;
        }
        return {
            id: `${IMAGE_PREVIEW_PREFIX}${entry.assetId}`,
            title: entry.title,
            icon: imageIcon(),
            component: ImagePreviewEditor,
            closable: true,
            payload: { asset },
        };
    }
    if (entry.kind === "assetAudio") {
        const assetsService = ctx.services.get<AssetsService>(Services.Assets);
        const asset = assetsService.getAssets()[AssetType.Audio][entry.assetId] as Asset<AssetType.Audio> | undefined;
        if (!asset) {
            return null;
        }
        return {
            id: `${AUDIO_PREVIEW_PREFIX}${entry.assetId}`,
            title: entry.title,
            icon: audioIcon(),
            component: AudioPreviewEditor,
            closable: true,
            payload: { asset },
        };
    }
    if (entry.kind === "assetText") {
        const assetsService = ctx.services.get<AssetsService>(Services.Assets);
        const asset = assetsService.getAssets()[AssetType.Other][entry.assetId] as Asset<AssetType.Other> | undefined;
        // The extension check runs again on restore, not just on open: an asset renamed from
        // `plan.md` to `plan.psd` between sessions must not come back in a text editor.
        if (!asset || !isTextEditableAsset(asset)) {
            return null;
        }
        return {
            id: getTextEditorTabId(entry.assetId),
            title: entry.title,
            icon: textIcon(),
            component: TextEditor,
            closable: true,
            payload: { asset },
        };
    }
    if (entry.kind === "blueprintScript") {
        // No existence check: the disk owns `scripts/`, so a file that is gone is a state the tab
        // itself draws (and can be refreshed out of), not a reason to drop the tab silently.
        return {
            id: getScriptPreviewTabId(entry.scriptRef),
            title: entry.title,
            icon: scriptIcon(),
            component: ScriptPreviewEditor,
            closable: true,
            payload: { scriptRef: entry.scriptRef },
        };
    }
    if (entry.kind === "storyScene") {
        const storyService = ctx.services.get<StoryService>(Services.Story);
        if (!storyService.getStoryEntry(entry.payload.storyId)) {
            return null;
        }
        // A cold session can precede the story's first read. The scene editor checks again
        // when the document arrives.
        const document = storyService.getLoadedStoryDocument(entry.payload.storyId);
        if (document && !document.scenes[entry.payload.sceneId]) {
            return null;
        }
        return {
            id: getStorySceneEditorTabId(entry.payload.storyId, entry.payload.sceneId),
            title: entry.title,
            icon: storyIcon(),
            component: StorySceneEditorTab,
            closable: true,
            // Older sessions saved the flow-map gesture alongside the scene.
            payload: withoutDraftJump(entry.payload),
        };
    }
    if (entry.kind === "storyMotion") {
        const storyService = ctx.services.get<StoryService>(Services.Story);
        if (!storyService.listAnimationAssets().some(animation => animation.id === entry.payload.animationId)) {
            return null;
        }
        return {
            ...createStoryMotionEditorTab(entry.payload),
            title: entry.title,
        };
    }
    return null;
}

/**
 * Rebuild a live layout subtree, dropping tabs whose resource is gone (deleted scene/asset/…).
 * Returns null for a subtree that ends up with no tabs at all, so its pane collapses rather than
 * restoring as an empty split.
 */
function buildLayoutNode(ctx: WorkspaceContext, node: SerializedEditorNode): EditorLayout | null {
    if (node.kind === "group") {
        const tabs: EditorTabDefinition[] = [];
        for (const entry of node.tabs) {
            const def = buildTabDefinition(ctx, entry);
            if (def) {
                tabs.push(def);
            }
        }
        if (tabs.length === 0) {
            return null;
        }
        const focus = node.focus && tabs.some(tab => tab.id === node.focus) ? node.focus : tabs[tabs.length - 1].id;
        return { id: node.id, tabs, focus };
    }

    const first = buildLayoutNode(ctx, node.first);
    const second = buildLayoutNode(ctx, node.second);
    if (!first) {
        return second;
    }
    if (!second) {
        return first;
    }
    return { id: node.id, direction: node.direction, ratio: node.ratio, first, second };
}

/** Depth-first list of the groups in a rebuilt layout. */
function collectLayoutGroups(layout: EditorLayout): EditorGroup[] {
    if ("tabs" in layout) {
        return [layout];
    }
    return [...collectLayoutGroups(layout.first), ...collectLayoutGroups(layout.second)];
}

/**
 * Restore the editor layout - splits, ratios and per-pane focus - from a validated session.
 * Skips tabs that cannot be deserialized (missing resources). Returns how many tabs were restored.
 */
export function restoreWorkspaceEditorSession(
    ctx: WorkspaceContext,
    session: WorkspaceEditorSessionV2,
    uiService: UIService,
): number {
    const store = uiService.getStore();
    const layout = buildLayoutNode(ctx, session.layout);
    if (!layout) {
        return 0;
    }

    store.restoreEditorLayout(layout);

    const groups = collectLayoutGroups(layout);
    const activeGroup = groups.find(group => group.id === session.activeGroupId) ?? groups[0];
    if (activeGroup?.focus) {
        uiService.focus.setFocus(FocusArea.Editor, activeGroup.focus);
    }

    return groups.reduce((total, group) => total + group.tabs.length, 0);
}
